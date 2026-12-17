import { Inject, Injectable, Logger, Optional, type OnApplicationBootstrap } from '@nestjs/common';
import type { AnalysisResult, Attachment, Submission } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { FILE_STORAGE } from '../../infrastructure/storage/storage.module';
import type { FileStorage } from '../../infrastructure/storage/file-storage.interface';
import {
  ANALYSIS_ENGINE,
  AnalysisEngineUnavailableError,
  type AnalysisEngine,
  type AnalysisOutput,
  type QuestionAssignmentType,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { isOwnSubmission } from '../submissions/own-submission';
import type { ImportAnalysisDto } from './dto/import-analysis.dto';
import type { TriggerAnalysisDto } from './dto/trigger-analysis.dto';
import { parseImportedAnalysis } from './import-analysis.util';

const QUESTION_TYPES = new Set<string>(['MULTIPLE_CHOICE', 'SEMANTIC', 'PRAGMATIC', 'READING', 'LISTENING', 'EXAM']);

/** 問答題寫到幾個英文字，才當成需要檢查拼字與文法的長篇回答；短答、聽寫不用。 */
const LONG_ANSWER_WORDS = 20;

/** 沒有選項的題目裡，學生寫成長篇的回答。 */
export function longAnswers(questions: unknown[], answers: Record<string, string>): string {
  return (questions as { id: string; options?: unknown[] }[])
    .filter((q) => !q.options?.length)
    .map((q) => answers[q.id]?.trim() ?? '')
    .filter((text) => (text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? []).length >= LONG_ANSWER_WORDS)
    .join('\n\n');
}

/** 同時進行中的分析上限（docs/analysis-service.md：單實例單教師量體）。 */
const MAX_CONCURRENT = 3;

const NO_WRITING = { spellingCount: 0, grammarCount: 0, semanticCount: 0, wordCount: 0 };

type InputSource = 'content' | 'latestFile' | 'longAnswers';

/** 題目型作業存在 resultJson 的內容；writingNote 是拼字與文法檢查失敗的說明。 */
interface QuestionResult {
  errors: unknown[];
  summary: Record<string, number>;
  items?: unknown[];
  assistSummary?: unknown;
  writingNote?: string | null;
}

interface QueueItem {
  resultId: string;
  inputSource: InputSource;
}

interface SubmissionContext {
  submission: Submission & {
    attachments: Attachment[];
    assignment: { type: string; questions: unknown; class: { teacherId: string } };
  };
}

@Injectable()
export class AnalysisService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AnalysisService.name);
  private running = 0;
  private readonly queue: QueueItem[] = [];

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ANALYSIS_ENGINE) private readonly engine: AnalysisEngine,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Optional() private readonly aiSettings?: AiSettingsService,
  ) {}

  /** 佇列在記憶體裡，重啟就沒了；把上次沒跑完的標為失敗，否則畫面會一直顯示分析中且不能重跑。 */
  // shortcut: 假設只有一個 backend 實例，要水平擴充時改用外部佇列
  async onApplicationBootstrap(): Promise<void> {
    const { count } = await this.prisma.analysisResult.updateMany({
      where: { status: { in: ['PENDING', 'PROCESSING'] } },
      data: {
        status: 'FAILED',
        errorCode: ErrorCode.ANALYSIS_FAILED,
        errorMessage: '系統剛才重新啟動，這次分析中斷了，請重新執行。',
        completedAt: new Date(),
      },
    });
    if (count > 0) this.logger.warn(`${count} 筆未完成的分析因重啟標為 FAILED`);
  }

  /** 觸發分析：建立 PENDING 紀錄 → 202，實際執行由內部 worker 非同步處理。 */
  async trigger(user: AuthenticatedUser, submissionId: string, dto: TriggerAnalysisDto) {
    const ctx = await this.loadAccessibleSubmission(user, submissionId);

    if (ctx.submission.status === 'IN_PROGRESS') {
      throw AppException.conflict(ErrorCode.SUBMISSION_NOT_ACCEPTABLE, '學生還在作答，交卷後才能分析', { submissionId });
    }
    const hasContent = Boolean(ctx.submission.content?.trim());
    const hasFile = ctx.submission.attachments.length > 0;
    if (QUESTION_TYPES.has(ctx.submission.assignment.type)) {
      if (!ctx.submission.answers || !Array.isArray(ctx.submission.assignment.questions)) {
        throw AppException.unprocessable(ErrorCode.ANALYSIS_NO_CONTENT, '此提交沒有題目作答可分析', {
          submissionId,
        });
      }
      if (
        dto.inputSource === 'longAnswers' &&
        !longAnswers(ctx.submission.assignment.questions, ctx.submission.answers as Record<string, string>)
      ) {
        throw AppException.unprocessable(
          ErrorCode.ANALYSIS_NO_CONTENT,
          `沒有 ${LONG_ANSWER_WORDS} 個英文字以上的回答可以檢查`,
          { submissionId },
        );
      }
    } else if (dto.inputSource === 'longAnswers') {
      throw AppException.unprocessable(ErrorCode.ANALYSIS_NO_CONTENT, '這份作業沒有題目，請直接分析作文', {
        submissionId,
      });
    } else if (dto.inputSource === 'content' && !hasContent && !hasFile) {
      throw AppException.unprocessable(
        ErrorCode.ANALYSIS_NO_CONTENT,
        '提交沒有可分析的內容',
        { submissionId },
      );
    }
    if (dto.inputSource === 'latestFile' && !hasFile) {
      throw AppException.unprocessable(
        ErrorCode.ANALYSIS_NO_CONTENT,
        '提交沒有可分析的檔案',
        { submissionId },
      );
    }

    const running = await this.prisma.analysisResult.count({
      where: { submissionId, status: { in: ['PENDING', 'PROCESSING'] } },
    });
    if (running > 0) {
      throw AppException.conflict(ErrorCode.ANALYSIS_ALREADY_RUNNING, '此提交已有分析進行中', {
        submissionId,
      });
    }

    const record = await this.prisma.analysisResult.create({
      data: {
        submissionId,
        requestedByUserId: user.userId,
        language: dto.language,
        status: 'PENDING',
      },
    });

    this.enqueue(record.id, dto.inputSource);
    return this.toSummary(record);
  }

  async getLatest(user: AuthenticatedUser, submissionId: string, includeAll: boolean) {
    await this.loadAccessibleSubmission(user, submissionId);
    const rows = await this.prisma.analysisResult.findMany({
      where: { submissionId },
      orderBy: { createdAt: 'desc' },
      take: includeAll ? 20 : 1,
    });
    if (rows.length === 0) {
      throw AppException.notFound(ErrorCode.ANALYSIS_NOT_FOUND, '尚無分析結果', { submissionId });
    }
    const details = [];
    for (const row of rows) {
      details.push(await this.toDetail(row, user.role));
    }
    return includeAll ? { data: details } : details[0];
  }

  /** 匯入網頁訂閱 AI（ChatGPT / Claude / Gemini）批改結果，免 API 費直接存為 COMPLETED 分析紀錄。 */
  async importResult(user: AuthenticatedUser, submissionId: string, dto: ImportAnalysisDto) {
    const ctx = await this.loadAccessibleSubmission(user, submissionId);
    const parsed = parseImportedAnalysis(dto, ctx.submission.content ?? '');
    const now = new Date();
    const source = dto.source ?? 'chatgpt_web';

    const record = await this.prisma.analysisResult.create({
      data: {
        submissionId,
        requestedByUserId: user.userId,
        language: dto.language ?? 'en',
        status: 'COMPLETED',
        engineVersion: 'web-subscription-1.0',
        resultJson: {
          errors: parsed.errors,
          summary: parsed.summary,
          source,
        } as object,
        startedAt: now,
        completedAt: now,
      },
    });
    this.logger.log(`analysis ${record.id} imported (${source}, ${parsed.errors.length} errors)`);
    return this.toDetail(record, user.role);
  }

  // ── worker（in-process queue，並發上限 MAX_CONCURRENT） ────────────────

  private enqueue(resultId: string, inputSource: InputSource): void {
    this.queue.push({ resultId, inputSource });
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.running >= MAX_CONCURRENT) {
      return;
    }
    const item = this.queue.shift();
    if (!item) {
      return;
    }
    this.running += 1;
    try {
      await this.execute(item.resultId, item.inputSource);
    } finally {
      this.running -= 1;
      if (this.queue.length > 0) {
        void this.pump();
      }
    }
  }

  private async execute(resultId: string, inputSource: InputSource): Promise<void> {
    const record = await this.prisma.analysisResult.findUnique({
      where: { id: resultId },
      include: {
        submission: {
          include: {
            attachments: { orderBy: { createdAt: 'desc' } },
            assignment: { include: { class: true } },
            student: true,
          },
        },
      },
    });
    if (!record || record.status !== 'PENDING') {
      return;
    }

    await this.prisma.analysisResult.update({
      where: { id: resultId },
      data: { status: 'PROCESSING', startedAt: new Date() },
    });

    try {
      let output: AnalysisOutput;
      let annotatedPdfKey: string | null = null;

      const llmConfig = await this.aiSettings?.resolveLlmConfigForUsers([
        record.requestedByUserId,
        record.submission.assignment.class.teacherId,
      ]);

      if (QUESTION_TYPES.has(record.submission.assignment.type)) {
        await this.executeQuestionAssist(resultId, inputSource, record.language, record.submission, llmConfig);
        return;
      }

      const useFile =
        inputSource === 'latestFile' ||
        (inputSource === 'content' && !record.submission.content?.trim() && record.submission.attachments.length > 0);

      if (useFile) {
        const attachment = record.submission.attachments[0];
        const data = await this.storage.getObject(attachment.storageKey);
        const fileOutput = await this.engine.analyzeFile({
          data,
          filename: attachment.filename,
          mimeType: attachment.mimeType,
          language: record.language,
          ...(llmConfig ? { llmConfig } : {}),
        });
        output = fileOutput;
        if (fileOutput.annotatedPdfBase64) {
          annotatedPdfKey = `analysis/${resultId}/annotated.pdf`;
          await this.storage.putObject(
            annotatedPdfKey,
            Buffer.from(fileOutput.annotatedPdfBase64, 'base64'),
            'application/pdf',
          );
        }
      } else {
        output = await this.engine.analyzeText({
          text: record.submission.content ?? '',
          language: record.language,
          ...(llmConfig ? { llmConfig } : {}),
        });
      }

      await this.prisma.analysisResult.update({
        where: { id: resultId },
        data: {
          status: 'COMPLETED',
          resultJson: { errors: output.errors, summary: output.summary } as object,
          engineVersion: output.engineVersion,
          annotatedPdfKey,
          completedAt: new Date(),
        },
      });
      this.logger.log(`analysis ${resultId} COMPLETED（${output.errors.length} errors）`);
    } catch (error) {
      const { code, message } = this.mapEngineError(error);
      await this.prisma.analysisResult.update({
        where: { id: resultId },
        data: {
          status: 'FAILED',
          errorCode: code,
          errorMessage: message,
          completedAt: new Date(),
        },
      });
      this.logger.warn(`analysis ${resultId} FAILED：${code} — ${message}`);
    }
  }

  /**
   * 題目型作業：逐題建議存入 resultJson.items，長篇回答的拼字與文法存入 errors。
   * 兩種檢查由老師分開執行（各要呼叫 AI），每次只更新自己那一半，另一半沿用這份作答先前的結果。
   */
  private async executeQuestionAssist(
    resultId: string,
    inputSource: InputSource,
    language: string,
    submission: Submission & { assignment: { type: string; description: string | null; questions: unknown } },
    llmConfig: Awaited<ReturnType<AiSettingsService['resolveLlmConfigForUsers']>> | undefined,
  ): Promise<void> {
    const questions = submission.assignment.questions as unknown[];
    const answers = (submission.answers ?? {}) as Record<string, string>;
    const llm = llmConfig ? { llmConfig } : {};
    const previous = await this.prisma.analysisResult.findFirst({
      // 重新提交之前的結果對應的是舊作答，不能沿用
      where: { submissionId: submission.id, status: 'COMPLETED', createdAt: { gte: submission.submittedAt } },
      orderBy: { createdAt: 'desc' },
    });
    const result = {
      errors: [],
      summary: NO_WRITING,
      items: [],
      ...(previous?.resultJson as object | undefined),
    } as QuestionResult;

    if (inputSource === 'longAnswers') {
      try {
        const writing = await this.engine.analyzeText({ text: longAnswers(questions, answers), language, ...llm });
        Object.assign(result, { errors: writing.errors, summary: writing.summary, writingNote: null });
      } catch (error) {
        // 不標成 FAILED，否則先前的逐題建議會跟著看不到
        result.writingNote = `拼字與文法沒有檢查成功。${this.mapEngineError(error).message}`;
      }
    } else {
      if (!this.engine.assistQuestions) {
        throw new AnalysisEngineUnavailableError('分析引擎不支援題目輔助');
      }
      const output = await this.engine.assistQuestions({
        assignmentType: submission.assignment.type as QuestionAssignmentType,
        passage: submission.assignment.description ?? '',
        questions,
        answers,
        ...llm,
      });
      Object.assign(result, { items: output.items, assistSummary: output.summary });
    }
    await this.prisma.analysisResult.update({
      where: { id: resultId },
      data: {
        status: 'COMPLETED',
        resultJson: result as object,
        engineVersion: 'question-assist-1.0',
        completedAt: new Date(),
      },
    });
    this.logger.log(`analysis ${resultId} COMPLETED（${inputSource}）`);
  }

  private mapEngineError(error: unknown): { code: string; message: string } {
    if (error instanceof AnalysisEngineUnavailableError) {
      return { code: ErrorCode.ANALYSIS_ENGINE_UNAVAILABLE, message: error.message };
    }
    const anyError = error as { status?: number; code?: string; message?: string };
    if (anyError?.code === 'ANALYZER_OCR_NO_TEXT') {
      return { code: ErrorCode.ANALYSIS_OCR_FAILED, message: '讀不到檔案裡的文字，請換一份更清楚的掃描檔或照片。' };
    }
    if (anyError?.code === 'ANALYZER_INVALID_LANGUAGE') {
      return { code: ErrorCode.ANALYSIS_FAILED, message: `不支援的語言：${anyError.message ?? ''}` };
    }
    // sidecar 的 4xx 訊息已是給使用者看的；其他例外（S3、DB…）只進日誌
    if (anyError?.code?.startsWith?.('ANALYZER_') && anyError.message) {
      return { code: ErrorCode.ANALYSIS_FAILED, message: anyError.message };
    }
    this.logger.error(`analysis 未預期錯誤：${error instanceof Error ? error.stack : String(error)}`);
    return { code: ErrorCode.ANALYSIS_FAILED, message: 'AI 分析時發生問題，請稍後再試。' };
  }

  // ── 存取與 DTO ──────────────────────────────────────────────────────────

  private async loadAccessibleSubmission(user: AuthenticatedUser, submissionId: string): Promise<SubmissionContext> {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        attachments: true,
        assignment: { include: { class: true } },
      },
    });
    if (!submission) {
      throw AppException.notFound(ErrorCode.SUBMISSION_NOT_FOUND, '找不到該提交', { submissionId });
    }
    if (user.role === 'STUDENT' && !(await isOwnSubmission(this.prisma, submissionId, user.userId))) {
      throw AppException.forbidden('僅能分析自己的提交', { submissionId });
    }
    if (user.role === 'TEACHER' && submission.assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('無權分析此提交', { submissionId });
    }
    return { submission: submission as SubmissionContext['submission'] };
  }

  private toSummary(record: AnalysisResult) {
    return {
      id: record.id,
      submissionId: record.submissionId,
      status: record.status,
      language: record.language,
      errorCode: record.errorCode,
      errorMessage: record.errorMessage,
      createdAt: record.createdAt,
      completedAt: record.completedAt?.toISOString() ?? null,
    };
  }

  private async toDetail(record: AnalysisResult, viewerRole: string) {
    const result = (record.resultJson ?? null) as QuestionResult | null;
    let annotatedPdfAttachmentId: string | null = null;
    if (record.annotatedPdfKey) {
      const attachment = await this.prisma.attachment.findUnique({
        where: { storageKey: record.annotatedPdfKey },
        select: { id: true },
      });
      annotatedPdfAttachmentId = attachment?.id ?? null;
      if (!attachment) {
        // 標註 PDF 尚未有 Attachment 列（觸發者下載用）→ 補建
        const created = await this.prisma.attachment.create({
          data: {
            storageKey: record.annotatedPdfKey,
            filename: 'annotated.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 0,
            uploadedByUserId: record.requestedByUserId,
          },
        });
        annotatedPdfAttachmentId = created.id;
      }
    }
    // 題目型的結果含對錯與參考答案線索，批改前學生仍可重交，所以只給教師端
    const hidden = Boolean(result?.items) && viewerRole === 'STUDENT';
    return {
      ...this.toSummary(record),
      result: result
        ? {
            errors: hidden ? [] : result.errors,
            summary: hidden ? NO_WRITING : result.summary,
            ...(result.items && !hidden
              ? { items: result.items, assistSummary: result.assistSummary, writingNote: result.writingNote }
              : {}),
          }
        : null,
      annotatedPdfAttachmentId,
    };
  }
}
