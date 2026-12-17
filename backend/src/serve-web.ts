import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const isApi = (path: string): boolean => /^\/(v1|docs)(\/|$)/.test(path);

/** 把瀏覽器的上傳原樣轉給儲存空間；網址已帶簽章，這裡不另外授權。 */
function forwardUpload(storage: URL, path: string, req: IncomingMessage, res: ServerResponse): void {
  const length = Number(req.headers['content-length']);
  if (!(length > 0 && length <= MAX_UPLOAD_BYTES)) {
    res.writeHead(413).end();
    return;
  }
  const send = storage.protocol === 'https:' ? httpsRequest : httpRequest;
  const upstream = send(
    {
      // 主機只從設定來，不用請求裡的
      hostname: storage.hostname,
      port: storage.port,
      path,
      method: 'PUT',
      headers: {
        'content-length': length,
        'content-type': req.headers['content-type'] ?? 'application/octet-stream',
      },
    },
    (reply) => {
      res.writeHead(reply.statusCode ?? 502);
      reply.pipe(res);
    },
  );
  upstream.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
  req.on('aborted', () => upstream.destroy());
  req.pipe(upstream);
}

/**
 * 單一服務部署（免費雲端只有一個容器）：由 backend 提供網頁並代轉上傳，取代 Caddy。
 * 要在 configureApp 之前呼叫，helmet 的 CSP 只套用在 API。標頭與 frontend/Caddyfile 一致。
 */
export function serveWeb(app: NestExpressApplication, root: string, storageEndpoint: string, bucket: string): void {
  const storage = new URL(storageEndpoint);
  const uploadPath = `${storage.pathname.replace(/\/+$/, '')}/${bucket}/`;

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isApi(req.path)) return next();
    if (req.method === 'PUT') {
      // 解析後再檢查：網址可能帶 .. 或整個換成別的主機
      const target = URL.canParse(req.originalUrl, storage.origin) && new URL(req.originalUrl, storage.origin);
      if (target && target.origin === storage.origin && target.pathname.startsWith(uploadPath)) {
        return forwardUpload(storage, target.pathname + target.search, req, res);
      }
      return next();
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.setHeader(
      'Cache-Control',
      req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    next();
  });
  app.useStaticAssets(root, { index: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isApi(req.path) || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root, cacheControl: false });
  });
}
