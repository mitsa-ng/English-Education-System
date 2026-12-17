import { describe, expect, it, jest } from '@jest/globals';
import { AnalysisService } from './analysis.service';
import {
  AnalysisEngineUnavailableError,
  type AnalysisEngine,
  type AnalysisOutput,
  type FileAnalysisOutput,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import type { FileStorage } from '../../infrastructure/storage/file-storage.interface';
import type { PrismaService } from '../../infrastructure/database/prisma.module';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-codes';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeOutput(errors: AnalysisOutput['errors'] = []): AnalysisOutput {
  return {
    engineVersion: 'test-engine-1.0',
    language: 'en',
    errors,
    summary: { spellingCount: 0, grammarCount: 0, semanticCount: 0, wordCount: 5 },
  };
}

function makeHarness() {
  const records = new Map<string, Record<string, unknown>>();
  const submissions = new Map<string, Record<string, unknown>>();
  let idSeq = 1;

  const prisma = {
    submission: {
      findUnique: jest.fn(async ({ where: { id } }: { where: { id: string } }) => submissions.get(id) ?? null),
      count: jest.fn(async () => 1),
    },
    analysisResult: {
      count: jest.fn(async ({ where: { submissionId, status } }: { where: { submissionId: string; status: { in: string[] } } }) => {
        let count = 0;
        for (const r of records.values()) {
          if (r.submissionId === submissionId && status.in.includes(r.status as string)) {
            count += 1;
          }
        }
        return count;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `res-${idSeq++}`;
        const row = {
          id,
          ...data,
          errorCode: null,
          errorMessage: null,
          resultJson: null,
          annotatedPdfKey: null,
          engineVersion: null,
          createdAt: new Date(),
          startedAt: null,
          completedAt: null,
        };
        records.set(id, row);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: { where: { status: { in: string[] } }; data: Record<string, unknown> }) => {
        const hits = [...records.entries()].filter(([, r]) => where.status.in.includes(r.status as string));
        hits.forEach(([id, r]) => records.set(id, { ...r, ...data }));
        return { count: hits.length };
      }),
      findMany: jest.fn(async ({ where: { submissionId } }: { where: { submissionId: string } }) =>
        [...records.values()].filter((r) => r.submissionId === submissionId),
      ),
      findFirst: jest.fn(
        async ({ where }: { where: { submissionId: string; status: string; createdAt: { gte: Date } } }) =>
          [...records.values()]
            .filter(
              (r) =>
                r.submissionId === where.submissionId &&
                r.status === where.status &&
                (r.createdAt as Date) >= where.createdAt.gte,
            )
            .at(-1) ?? null,
      ),
      findUnique: jest.fn(async ({ where: { id } }: { where: { id: string } }) => {
        const row = records.get(id);
        if (!row) return null;
        return {
          ...row,
          submission: submissions.get(row.submissionId as string),
        };
      }),
      update: jest.fn(async ({ where: { id }, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = records.get(id);
        if (!existing) throw new Error(`missing record ${id}`);
        const updated = { ...existing, ...data };
        records.set(id, updated);
        return updated;
      }),
    },
  };

  const assistQuestions = jest.fn<NonNullable<AnalysisEngine['assistQuestions']>>();
  const engine: jest.Mocked<AnalysisEngine> = {
    healthCheck: jest.fn(),
    analyzeText: jest.fn(),
    analyzeFile: jest.fn(),
    assistQuestions,
  };

  const storage: jest.Mocked<FileStorage> = {
    ensureBucket: jest.fn(async () => true),
    presignPut: jest.fn(),
    presignGet: jest.fn(),
    getObject: jest.fn(async () => new Uint8Array([1, 2, 3])),
    putObject: jest.fn(async () => undefined),
    deleteObject: jest.fn(async () => undefined),
  };

  const service = new AnalysisService(
    prisma as unknown as PrismaService,
    engine,
    storage,
  );

  const teacher: AuthenticatedUser = {
    userId: 'teacher-1',
    role: 'TEACHER',
  };

  function seedSubmission(
    id: string,
    opts: { content?: string | null; hasAttachment?: boolean; assignment?: Record<string, unknown>; answers?: unknown; submittedAt?: Date } = {},
  ) {
    submissions.set(id, {
      id,
      submittedAt: opts.submittedAt ?? new Date(0),
      answers: opts.answers ?? null,
      content: opts.content ?? 'Sample English essay content.',
      attachments: opts.hasAttachment
        ? [
            {
              id: `att-${id}`,
              storageKey: `submissions/${id}/essay.pdf`,
              filename: 'essay.pdf',
              mimeType: 'application/pdf',
              createdAt: new Date(),
            },
          ]
        : [],
      assignment: { type: 'ESSAY', questions: null, description: null, ...opts.assignment, class: { teacherId: teacher.userId } },
      student: { userId: 'student-1' },
    });
  }

  return { service, prisma, engine, assistQuestions, storage, records, teacher, seedSubmission };
}

async function flushMicrotasks(ticks = 10) {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe('AnalysisService — 題目型作業走依題型輔助', () => {
  it('選擇題提交：呼叫 assistQuestions、不走作文分析，items 存入結果', async () => {
    const { service, engine, assistQuestions, records, teacher, seedSubmission } = makeHarness();
    const questions = [{ id: 'q1', prompt: 'p', options: ['a', 'b'], answer: 'B' }];
    seedSubmission('sub-mc', {
      content: null,
      assignment: { type: 'MULTIPLE_CHOICE', questions, description: 'passage' },
      answers: { q1: 'A' },
    });
    const items = [
      { questionId: 'q1', studentAnswer: 'A', maxPoints: 1, verdict: 'incorrect' as const, suggestedPoints: 0, rationale: '', teachingTip: '' },
    ];
    assistQuestions.mockResolvedValueOnce({
      items,
      summary: { questionCount: 1, answeredCount: 1, suggestedTotal: 0, maxTotal: 1, aiUsed: false, note: null },
    });

    const summary = await service.trigger(teacher, 'sub-mc', { language: 'en', inputSource: 'content' });
    await flushMicrotasks();

    expect(assistQuestions).toHaveBeenCalledWith(
      expect.objectContaining({ assignmentType: 'MULTIPLE_CHOICE', passage: 'passage', questions, answers: { q1: 'A' } }),
    );
    expect(engine.analyzeText).not.toHaveBeenCalled();
    const finalRecord = records.get(summary.id);
    expect(finalRecord?.status).toBe('COMPLETED');
    expect((finalRecord?.resultJson as { items: unknown[] }).items).toEqual(items);

    // 教師看得到逐題建議；學生拿不到（避免批改前看到對錯再重交）
    const student: AuthenticatedUser = { userId: 'student-1', role: 'STUDENT' };
    expect(JSON.stringify(await service.getLatest(teacher, 'sub-mc', false))).toContain('"verdict"');
    expect(JSON.stringify(await service.getLatest(student, 'sub-mc', false))).not.toContain('"verdict"');
  });

  it('長篇回答：老師按了才檢查拼字與文法，和逐題建議互不覆蓋；失敗時保留逐題建議', async () => {
    const { service, engine, assistQuestions, records, teacher, seedSubmission } = makeHarness();
    const long = 'Last summer I goed to Taipei with my family and we ate many delicious foods near the old river every single night.';
    const questions = [{ id: 'q1', prompt: 'a', options: ['x', 'y'] }, { id: 'q2', prompt: 'b' }, { id: 'q3', prompt: 'c' }];
    seedSubmission('sub-long', {
      content: null,
      assignment: { type: 'EXAM', questions },
      answers: { q1: 'A', q2: 'He was late.', q3: long },
    });
    const items = [
      { questionId: 'q3', studentAnswer: long, maxPoints: 1, verdict: 'partial' as const, suggestedPoints: 1, rationale: '', teachingTip: '' },
    ];
    const assistSummary = { questionCount: 3, answeredCount: 3, suggestedTotal: 0, maxTotal: 3, aiUsed: true, note: null };
    assistQuestions.mockResolvedValue({ items, summary: assistSummary });
    const errors = [{ type: 'grammar' as const, original: 'goed', suggestion: 'went', explanation: null, offset: 14, length: 4 }];
    const summary = { spellingCount: 0, grammarCount: 1, semanticCount: 0, wordCount: 21 };
    const run = async (inputSource: 'content' | 'longAnswers') => {
      const { id } = await service.trigger(teacher, 'sub-long', { language: 'en', inputSource });
      await flushMicrotasks(20);
      return records.get(id);
    };

    await run('content');
    expect(engine.analyzeText).not.toHaveBeenCalled();

    engine.analyzeText.mockRejectedValueOnce(new AnalysisEngineUnavailableError('AI 沒有回應'));
    expect(await run('longAnswers')).toMatchObject({
      status: 'COMPLETED',
      resultJson: { items, errors: [], writingNote: '拼字與文法沒有檢查成功。AI 沒有回應' },
    });

    engine.analyzeText.mockResolvedValueOnce({ engineVersion: 'x', language: 'en', errors, summary });
    const checked = await run('longAnswers');
    expect(engine.analyzeText).toHaveBeenLastCalledWith({ text: long, language: 'en' });
    expect(checked?.resultJson).toEqual({ items, assistSummary, errors, summary, writingNote: null });
    expect(assistQuestions).toHaveBeenCalledTimes(1);

    expect((await run('content'))?.resultJson).toMatchObject({ items, errors, summary });
    const student: AuthenticatedUser = { userId: 'student-1', role: 'STUDENT' };
    expect(JSON.stringify(await service.getLatest(student, 'sub-long', false))).not.toContain('goed');

    // 學生重新提交後，舊作答的結果不能沿用
    seedSubmission('sub-long', {
      content: null,
      assignment: { type: 'EXAM', questions },
      answers: { q3: long },
      submittedAt: new Date(Date.now() + 60_000),
    });
    expect((await run('content'))?.resultJson).toMatchObject({ items, errors: [] });
  });

  it('沒有長篇回答時不能檢查拼字與文法 → 422', async () => {
    const { service, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-short', {
      content: null,
      assignment: { type: 'READING', questions: [{ id: 'q1', prompt: 'a' }] },
      answers: { q1: 'He was late.' },
    });
    await expect(
      service.trigger(teacher, 'sub-short', { language: 'en', inputSource: 'longAnswers' }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: ErrorCode.ANALYSIS_NO_CONTENT }) });
  });

  it('題目型作業沒有作答 → 422 ANALYSIS_NO_CONTENT', async () => {
    const { service, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-empty', { content: null, assignment: { type: 'SEMANTIC', questions: [] } });
    await expect(
      service.trigger(teacher, 'sub-empty', { language: 'en', inputSource: 'content' }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: ErrorCode.ANALYSIS_NO_CONTENT }) });
  });
});

describe('AnalysisService — 狀態機與佇列 inputSource 保留', () => {
  it('正常文字分析：PENDING → PROCESSING → COMPLETED', async () => {
    const { service, engine, records, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-1', { content: 'He go to school.' });
    engine.analyzeText.mockResolvedValueOnce(makeOutput());

    const summary = await service.trigger(teacher, 'sub-1', {
      language: 'en',
      inputSource: 'content',
    });
    expect(summary.status).toBe('PENDING');

    await flushMicrotasks();

    const finalRecord = records.get(summary.id);
    expect(finalRecord?.status).toBe('COMPLETED');
    expect(finalRecord?.startedAt).toBeInstanceOf(Date);
    expect(finalRecord?.completedAt).toBeInstanceOf(Date);
    expect(engine.analyzeText).toHaveBeenCalledTimes(1);
    expect(engine.analyzeFile).not.toHaveBeenCalled();
  });

  it('引擎不可達時：狀態轉為 FAILED 並記錄 ANALYSIS_ENGINE_UNAVAILABLE', async () => {
    const { service, engine, records, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-fail', { content: 'Essay text' });
    engine.analyzeText.mockRejectedValueOnce(new AnalysisEngineUnavailableError('Ollama offline'));

    const summary = await service.trigger(teacher, 'sub-fail', {
      language: 'en',
      inputSource: 'content',
    });
    await flushMicrotasks();

    const finalRecord = records.get(summary.id);
    expect(finalRecord?.status).toBe('FAILED');
    expect(finalRecord?.errorCode).toBe(ErrorCode.ANALYSIS_ENGINE_UNAVAILABLE);
    expect(finalRecord?.errorMessage).toBe('Ollama offline');
  });

  it('重啟時把卡在分析中的紀錄標為 FAILED，已完成的不動', async () => {
    const { service, records } = makeHarness();
    records.set('stuck', { id: 'stuck', status: 'PROCESSING' });
    records.set('done', { id: 'done', status: 'COMPLETED' });
    await service.onApplicationBootstrap();
    expect(records.get('stuck')?.status).toBe('FAILED');
    expect(records.get('done')?.status).toBe('COMPLETED');
  });

  it('未預期例外（S3/DB 等）不把原始訊息存給使用者看', async () => {
    const { service, engine, records, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-raw', { content: 'Essay text' });
    engine.analyzeText.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.5:9000'));

    const summary = await service.trigger(teacher, 'sub-raw', { language: 'en', inputSource: 'content' });
    await flushMicrotasks();

    expect(records.get(summary.id)?.errorMessage).toBe('AI 分析時發生問題，請稍後再試。');
  });

  it('已有 PENDING/PROCESSING 任務時再觸發 → 拒絕並丟出 ANALYSIS_ALREADY_RUNNING', async () => {
    const { service, engine, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-dup', { content: 'Essay text' });
    const deferred = createDeferred<AnalysisOutput>();
    engine.analyzeText.mockReturnValueOnce(deferred.promise);

    await service.trigger(teacher, 'sub-dup', { language: 'en', inputSource: 'content' });

    await expect(
      service.trigger(teacher, 'sub-dup', { language: 'en', inputSource: 'content' }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: ErrorCode.ANALYSIS_ALREADY_RUNNING }),
    });

    deferred.resolve(makeOutput());
    await flushMicrotasks();
  });

  it('inputSource=latestFile 但沒有附件 → 422 ANALYSIS_NO_CONTENT', async () => {
    const { service, teacher, seedSubmission } = makeHarness();
    seedSubmission('sub-nofile', { content: 'Text only', hasAttachment: false });

    await expect(
      service.trigger(teacher, 'sub-nofile', { language: 'en', inputSource: 'latestFile' }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: ErrorCode.ANALYSIS_NO_CONTENT }),
    });
  });

  it('超過並發上限（MAX_CONCURRENT=3）排隊時，每個佇列項目保留各自的 inputSource', async () => {
    const { service, engine, storage, records, teacher, seedSubmission } = makeHarness();

    // 5 筆提交皆同時具備文字與附件，以區分 content vs latestFile 路由
    for (let i = 1; i <= 5; i += 1) {
      seedSubmission(`sub-${i}`, { content: `Essay ${i}`, hasAttachment: true });
    }

    const d1 = createDeferred<AnalysisOutput>();
    const d2 = createDeferred<AnalysisOutput>();
    const d3 = createDeferred<AnalysisOutput>();

    // 前 3 筆佔滿 MAX_CONCURRENT=3（皆為 content）
    engine.analyzeText
      .mockReturnValueOnce(d1.promise)
      .mockReturnValueOnce(d2.promise)
      .mockReturnValueOnce(d3.promise)
      // 第 5 筆（排隊中，inputSource='content'）
      .mockResolvedValueOnce(makeOutput());

    // 第 4 筆（排隊中，inputSource='latestFile'）應走 analyzeFile
    const fileOutput: FileAnalysisOutput = {
      ...makeOutput(),
      extractedText: 'Extracted OCR essay text',
      annotatedPdfBase64: Buffer.from('%PDF-1.4').toString('base64'),
    };
    engine.analyzeFile.mockResolvedValueOnce(fileOutput);

    const r1 = await service.trigger(teacher, 'sub-1', { language: 'en', inputSource: 'content' });
    const r2 = await service.trigger(teacher, 'sub-2', { language: 'en', inputSource: 'content' });
    const r3 = await service.trigger(teacher, 'sub-3', { language: 'en', inputSource: 'content' });
    // 第 4 筆排入 queue（latestFile），第 5 筆排入 queue（content）
    const r4 = await service.trigger(teacher, 'sub-4', { language: 'en', inputSource: 'latestFile' });
    const r5 = await service.trigger(teacher, 'sub-5', { language: 'en', inputSource: 'content' });

    await flushMicrotasks();
    // 前 3 筆尚未完成，第 4、5 筆應仍在 PENDING
    expect(records.get(r4.id)?.status).toBe('PENDING');
    expect(records.get(r5.id)?.status).toBe('PENDING');
    expect(engine.analyzeText).toHaveBeenCalledTimes(3);
    expect(engine.analyzeFile).toHaveBeenCalledTimes(0);

    // 釋放前 3 筆，讓排隊中的第 4 筆（latestFile）與第 5 筆（content）依序執行
    d1.resolve(makeOutput());
    d2.resolve(makeOutput());
    d3.resolve(makeOutput());
    await flushMicrotasks(20);

    expect(records.get(r1.id)?.status).toBe('COMPLETED');
    expect(records.get(r2.id)?.status).toBe('COMPLETED');
    expect(records.get(r3.id)?.status).toBe('COMPLETED');
    expect(records.get(r4.id)?.status).toBe('COMPLETED');
    expect(records.get(r5.id)?.status).toBe('COMPLETED');

    // 關鍵驗證：第 4 筆雖由前序 content 任務的 finally 觸發 pump，仍正確走 analyzeFile
    expect(engine.analyzeFile).toHaveBeenCalledTimes(1);
    expect(storage.getObject).toHaveBeenCalledWith('submissions/sub-4/essay.pdf');
    expect(storage.putObject).toHaveBeenCalledWith(
      `analysis/${r4.id}/annotated.pdf`,
      expect.any(Buffer),
      'application/pdf',
    );
    // 第 5 筆仍正確走 analyzeText（總計 3 + 1 = 4 次）
    expect(engine.analyzeText).toHaveBeenCalledTimes(4);
    expect(engine.analyzeText).toHaveBeenLastCalledWith({ text: 'Essay 5', language: 'en' });
  });
});
