import { ConfigService } from '@nestjs/config';
import { AnalyzerHttpClient } from './analyzer-http.client';

it('按停止會斷開分析服務的連線，回傳已收到的部分', async () => {
  jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
    const body = new ReadableStream({
      start: (c) => {
        c.enqueue(new TextEncoder().encode('{"delta":"寫到"}\n'));
        init!.signal!.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return new Response(body);
  });
  const stop = new AbortController();
  const client = new AnalyzerHttpClient(new ConfigService({ ANALYZER_URL: 'http://a.test' }));
  await expect(client.chat({ messages: [] }, () => stop.abort(), stop.signal)).resolves.toEqual({ reply: '寫到' });
});

it('收到 done 之後才斷線，不算失敗', async () => {
  let sent = false;
  const body = new ReadableStream({
    pull: (c) => {
      if (sent) return c.error(new Error('ECONNRESET'));
      sent = true;
      c.enqueue(new TextEncoder().encode('{"delta":"寫完"}\n{"done":true}\n'));
    },
  });
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(body));
  const client = new AnalyzerHttpClient(new ConfigService({ ANALYZER_URL: 'http://a.test' }));
  await expect(client.chat({ messages: [] }, () => undefined, new AbortController().signal)).resolves.toEqual({ reply: '寫完' });
});
