import { CreateMLCEngine, type MLCEngine } from '@mlc-ai/web-llm';
import { PROOFREAD_PROMPT, type WorkerReply } from './localEssayCheck';

const reply = (message: WorkerReply) => postMessage(message);
let engine: MLCEngine | undefined;

onmessage = async ({ data: chunks }: MessageEvent<string[]>) => {
  try {
    engine ??= await CreateMLCEngine('Qwen3.5-9B-q4f16_1-MLC', {
      initProgressCallback: ({ progress }) => reply({ loaded: progress }),
    });
    const outputs: string[] = [];
    for (const chunk of chunks) {
      reply({ checking: outputs.length + 1 });
      await engine.resetChat();
      const answer = await engine.chat.completions.create({
        messages: [
          { role: 'system', content: PROOFREAD_PROMPT },
          { role: 'user', content: chunk },
        ],
        temperature: 0,
        max_tokens: 2048,
        extra_body: { enable_thinking: false },
      });
      const { finish_reason, message } = answer.choices[0];
      // 寫到一半的當成讀不出來，免得漏掉的部分被當成沒有錯誤
      outputs.push(finish_reason === 'stop' ? (message.content ?? '') : '');
    }
    reply({ outputs });
  } catch (error) {
    reply({ error: String(error) });
  }
};
