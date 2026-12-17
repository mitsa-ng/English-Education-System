import { HttpStatus, Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Prisma, type AiChatMessage } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import {
  ANALYSIS_ENGINE,
  AnalysisEngineLostError,
  AnalysisEngineUnavailableError,
  type AnalysisEngine,
  type ChatEvent,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import { AnalyzerHttpError } from '../../infrastructure/analyzer-client/analyzer-http.client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { buildPageResult, toSkipTake } from '../../common/types/pagination';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { MAX_CONTEXT_CHARS, toHistory, trimHistory, withFiles, filesOf, type ChatTurn, type StoredFiles } from './chat-history';
import type { ListAiChatsQuery, SendAiChatMessageDto } from './dto/ai-chat.dto';

/** 重啟後只接著寫這段時間內開始的回覆。 */
const RESUME_WITHIN_MS = 10 * 60_000;
/** 分析服務斷線時等它重新啟動：最多約 45 秒。 */
const LOST_RETRIES = 15;
const LOST_RETRY_MS = 3000;

/** AiChat.pending 的內容。 */
type Pending = { messageId: string; text: string; model?: string; startedAt: number };

type Version = { question: string; answer: string };
const versionsOf = (message?: AiChatMessage): Version[] => (message?.versions as Version[] | null | undefined) ?? [];

/** 正在寫的回覆。 */
interface Run {
  userId: string;
  abort: AbortController;
  reply: string;
}

export interface SendEvents {
  onStart: (started: { chatId: string; userMessage: ReturnType<typeof toMessage> }) => void;
  /** restart：從頭再寫，前面收到的作廢。 */
  onEvent: (event: ChatEvent | { type: 'restart' }) => void;
}

@Injectable()
export class AiChatService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AiChatService.name);
  // shortcut: 記在這個行程裡，後端開到兩台以上時改放資料庫
  private readonly running = new Map<string, Run>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiSettings: AiSettingsService,
    @Inject(ANALYSIS_ENGINE) private readonly engine: AnalysisEngine,
  ) {}

  async list(user: AuthenticatedUser, query: ListAiChatsQuery) {
    const contains = { contains: query.q?.trim(), mode: 'insensitive' as const };
    const where: Prisma.AiChatWhereInput = {
      userId: user.userId,
      ...(contains.contains ? { OR: [{ title: contains }, { messages: { some: { content: contains } } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.aiChat.findMany({
        where,
        select: { id: true, title: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        ...toSkipTake(query.page, query.limit),
      }),
      this.prisma.aiChat.count({ where }),
    ]);
    return buildPageResult(rows, query.page, query.limit, total);
  }

  async get(user: AuthenticatedUser, chatId: string) {
    const chat = await this.findOwned(user, chatId);
    return {
      id: chat.id,
      title: chat.title,
      messages: chat.messages.map(toMessage),
      pendingReply: this.running.get(chatId)?.reply ?? null,
    };
  }

  async remove(user: AuthenticatedUser, chatId: string): Promise<void> {
    const { count } = await this.prisma.aiChat.deleteMany({ where: { id: chatId, userId: user.userId } });
    if (count === 0) throw chatNotFound(chatId);
    this.stop(user, chatId);
  }

  /** 問題一送出就存檔，回答寫完（或被停止）才補上；失敗時問題留著，老師可以重試。 */
  async send(user: AuthenticatedUser, dto: SendAiChatMessageDto, events: SendEvents) {
    // 先確認是自己的對話，才花 AI 額度、才送出前文
    const chat = dto.chatId ? await this.findOwned(user, dto.chatId) : null;
    const replaced = dto.replaceMessageId ? chat?.messages.findLast((m) => m.role === 'USER') : undefined;
    if (dto.replaceMessageId && replaced?.id !== dto.replaceMessageId) {
      throw AppException.conflict(ErrorCode.AI_CHAT_CONFLICT, '這則對話已經有新的訊息，請重新整理頁面再試。');
    }
    const files = replaced ? filesOf(replaced) : (dto.files ?? []).map(({ name, text }) => ({ name, text }));
    if (withFiles(dto.text, files).length > MAX_CONTEXT_CHARS) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        '這次的訊息加上檔案太長了，AI 一次讀不完。請縮短文字、少附幾個檔案，或拆成幾次詢問。',
      );
    }

    const chatId = chat?.id ?? randomUUID();
    this.assertIdle(chatId);
    const run: Run = { userId: user.userId, abort: new AbortController(), reply: '' };
    this.running.set(chatId, run);
    let question: AiChatMessage;
    try {
      question = replaced ?? (await this.saveQuestion(chatId, user.userId, dto.text, files));
      const pending: Pending = { messageId: question.id, text: dto.text, model: dto.model, startedAt: Date.now() };
      await this.prisma.aiChat.update({ where: { id: chatId }, data: { pending } });
      question = { ...question, content: dto.text };
    } catch (error) {
      this.running.delete(chatId);
      throw error;
    }
    return this.answer(chatId, question, chat?.messages ?? [], dto.model, run, events);
  }

  /** 後端重啟時，接著寫還沒寫完的回覆。 */
  async onApplicationBootstrap(): Promise<void> {
    const chats = await this.prisma.aiChat.findMany({
      where: { pending: { not: Prisma.DbNull } },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    for (const chat of chats) {
      const { messageId, text, model, startedAt } = chat.pending as unknown as Pending;
      const question = chat.messages.find((m) => m.id === messageId);
      // 太久以前的不再花額度，老師可以自己按再試一次；這也避免會讓後端當掉的內容一直重來
      if (!question || Date.now() - startedAt > RESUME_WITHIN_MS) {
        await this.prisma.aiChat.update({ where: { id: chat.id }, data: { pending: Prisma.DbNull, updatedAt: chat.updatedAt } });
        continue;
      }
      const run: Run = { userId: chat.userId, abort: new AbortController(), reply: '' };
      this.running.set(chat.id, run);
      this.answer(chat.id, { ...question, content: text }, chat.messages, model, run).catch((error: unknown) =>
        this.logger.warn(`重啟後接著寫失敗 chatId=${chat.id}：${String(error)}`),
      );
    }
  }

  private async answer(
    chatId: string,
    question: AiChatMessage,
    messages: AiChatMessage[],
    model: string | undefined,
    run: Run,
    events?: SendEvents,
  ) {
    try {
      events?.onStart({ chatId, userMessage: toMessage(question) });
      const current = withFiles(question.content, filesOf(question));
      const before = messages.filter((m) => m.createdAt < question.createdAt);
      const { kept, trimmed } = trimHistory(toHistory(before), current.length);
      const reply = await this.askAi([...kept, { role: 'user', content: current }], model, run, events?.onEvent);
      const saved = reply ? await this.saveAnswer(chatId, question, reply) : { question, answer: null };
      return {
        userMessage: toMessage(saved.question),
        assistantMessage: saved.answer && toMessage(saved.answer),
        historyTrimmed: trimmed,
      };
    } finally {
      await this.prisma.aiChat
        .updateMany({ where: { id: chatId }, data: { pending: Prisma.DbNull } })
        .catch((error: unknown) => this.logger.warn(`清除進行中標記失敗 chatId=${chatId}：${String(error)}`));
      this.running.delete(chatId);
    }
  }

  async selectVersion(user: AuthenticatedUser, chatId: string, messageId: string, version: number) {
    const chat = await this.findOwned(user, chatId);
    const at = chat.messages.findIndex((m) => m.id === messageId);
    const chosen = versionsOf(chat.messages[at])[version];
    const answer = chat.messages[at + 1];
    if (!chosen || !answer) throw AppException.notFound(ErrorCode.AI_CHAT_NOT_FOUND, '找不到這個版本', { chatId, messageId });
    this.assertIdle(chatId);
    const [userMessage, assistantMessage] = await this.prisma.$transaction([
      this.prisma.aiChatMessage.update({ where: { id: messageId }, data: { content: chosen.question, version } }),
      this.prisma.aiChatMessage.update({ where: { id: answer.id }, data: { content: chosen.answer } }),
    ]);
    return { userMessage: toMessage(userMessage), assistantMessage: toMessage(assistantMessage) };
  }

  private assertIdle(chatId: string): void {
    if (this.running.has(chatId)) {
      throw AppException.conflict(ErrorCode.AI_CHAT_CONFLICT, 'AI 還在回覆這則對話的上一則訊息，請等它寫完或先停止。');
    }
  }

  stop(user: AuthenticatedUser, chatId: string): void {
    const run = this.running.get(chatId);
    if (run?.userId === user.userId) run.abort.abort();
  }

  async rename(user: AuthenticatedUser, chatId: string, title: string): Promise<void> {
    const chat = await this.prisma.aiChat.findFirst({ where: { id: chatId, userId: user.userId } });
    if (!chat) throw chatNotFound(chatId);
    // 列表照 updatedAt 排，改名不該讓它跳到最前面
    await this.prisma.aiChat.update({ where: { id: chatId }, data: { title, updatedAt: chat.updatedAt } });
  }

  private async saveQuestion(chatId: string, userId: string, content: string, files: StoredFiles) {
    const title = [...content.replace(/\s+/g, ' ')].slice(0, 40).join('');
    const messages = { create: { role: 'USER' as const, content, files: files.length ? files : undefined } };
    const chat = await this.prisma.aiChat.upsert({
      where: { id: chatId },
      create: { id: chatId, userId, title, messages },
      update: { updatedAt: new Date(), messages },
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    return chat.messages[0];
  }

  private async saveAnswer(chatId: string, question: AiChatMessage, reply: string) {
    // 先後靠 createdAt 排序，回答一定要比問題晚
    const createdAt = new Date(Math.max(Date.now(), question.createdAt.getTime() + 1));
    const answer = { content: reply, createdAt };
    try {
      return await this.prisma.$transaction(async (tx) => {
        // 和回答一起清掉進行中標記：存好之後才當掉，重啟時不會再寫一次
        await tx.aiChat.update({ where: { id: chatId }, data: { updatedAt: createdAt, pending: Prisma.DbNull } });
        const old = await tx.aiChatMessage.findUniqueOrThrow({ where: { id: question.id } });
        const oldAnswer = await tx.aiChatMessage.findFirst({
          where: { chatId, role: 'ASSISTANT', createdAt: { gt: question.createdAt } },
        });
        if (!oldAnswer) {
          return {
            question: await tx.aiChatMessage.update({ where: { id: question.id }, data: { content: question.content } }),
            answer: await tx.aiChatMessage.create({ data: { chatId, role: 'ASSISTANT', ...answer } }),
          };
        }
        // 重新產生或修改問題：舊的問答留成前面的版本
        const before = versionsOf(old);
        const versions = [
          ...(before.length ? before : [{ question: old.content, answer: oldAnswer.content }]),
          { question: question.content, answer: reply },
        ];
        return {
          question: await tx.aiChatMessage.update({
            where: { id: question.id },
            data: { content: question.content, versions, version: versions.length - 1 },
          }),
          answer: await tx.aiChatMessage.update({ where: { id: oldAnswer.id }, data: answer }),
        };
      });
    } catch (error) {
      // AI 回覆的這段時間對話被刪掉了
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw chatNotFound(chatId);
      throw error;
    }
  }

  private async findOwned(user: AuthenticatedUser, chatId: string) {
    const chat = await this.prisma.aiChat.findFirst({
      where: { id: chatId, userId: user.userId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!chat) throw chatNotFound(chatId);
    return chat;
  }

  private async askAi(
    messages: ChatTurn[],
    model: string | undefined,
    run: Run,
    onEvent?: SendEvents['onEvent'],
  ): Promise<string> {
    try {
      if (!this.engine.chat) throw new AnalysisEngineUnavailableError('AI 助教目前無法使用，請稍後再試。');
      const llmConfig = await this.aiSettings.resolveLlmConfigForUsers([run.userId]);
      for (let retries = LOST_RETRIES; ; retries -= 1) {
        try {
          const { reply } = await this.engine.chat(
            { messages, llmConfig: llmConfig && model ? { ...llmConfig, model } : llmConfig },
            (event) => {
              if (event.type === 'delta') run.reply += event.text;
              onEvent?.(event);
            },
            run.abort.signal,
          );
          return reply.trim();
        } catch (error) {
          if (!(error instanceof AnalysisEngineLostError) || retries === 0) throw error;
          // 分析服務在重新啟動：等它回來，從頭再寫
          await sleep(LOST_RETRY_MS, undefined, { signal: run.abort.signal }).catch(() => undefined); // 按停止就不等了
          if (run.abort.signal.aborted) return run.reply.trim();
          run.reply = '';
          onEvent?.({ type: 'restart' });
        }
      }
    } catch (error) {
      if (error instanceof AnalysisEngineUnavailableError) {
        throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.ANALYSIS_ENGINE_UNAVAILABLE, error.message);
      }
      // sidecar 的 4xx 訊息已是給使用者看的
      if (error instanceof AnalyzerHttpError) {
        throw AppException.unprocessable(ErrorCode.ANALYSIS_FAILED, error.message);
      }
      this.logger.error(`AI 對話失敗：${String(error)}`);
      throw error;
    }
  }
}

function chatNotFound(chatId: string) {
  return AppException.notFound(ErrorCode.AI_CHAT_NOT_FOUND, '找不到該對話', { chatId });
}

function toMessage(row: AiChatMessage) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    fileNames: filesOf(row).map((f) => f.name),
    version: row.version,
    versionCount: Math.max(versionsOf(row).length, 1),
    createdAt: row.createdAt,
  };
}
