import { AiChatService } from './ai-chat.service';

it('回覆中不能切換版本', async () => {
  const messages = [{ id: 'q', versions: [{ question: 'Q', answer: 'A' }] }, { id: 'a' }];
  const prisma = { aiChat: { findFirst: async () => ({ id: 'c', messages }) }, $transaction: jest.fn() };
  const service = new AiChatService(prisma as never, {} as never, {} as never);
  (service as unknown as { running: Map<string, unknown> }).running.set('c', {});
  await expect(service.selectVersion({ userId: 'u' } as never, 'c', 'q', 0)).rejects.toMatchObject({ status: 409 });
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
