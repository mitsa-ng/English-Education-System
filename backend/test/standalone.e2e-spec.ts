import { createServer, request as rawRequest, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { canBackup } from '../src/modules/backup/pg-dump';
import { serveWeb } from '../src/serve-web';

describe('單一服務部署 e2e', () => {
  let app: NestExpressApplication;
  let storage: Server;
  const received: { url?: string; type?: string; host?: string; auth?: string; body: string }[] = [];

  beforeAll(async () => {
    storage = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        received.push({
          url: req.url,
          type: req.headers['content-type'],
          host: req.headers.host,
          auth: req.headers.authorization,
          body: Buffer.concat(chunks).toString(),
        });
        res.writeHead(200).end();
      });
    });
    await new Promise<void>((done) => storage.listen(0, '127.0.0.1', done));
    const root = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<html>app</html>');
    writeFileSync(join(root, 'assets', 'a.js'), '1');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    serveWeb(app, root, `http://127.0.0.1:${(storage.address() as AddressInfo).port}/storage/v1/s3`, 'bucket');
    configureApp(app);
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
    storage.close();
  });

  const http = () => request(app.getHttpServer());

  it('前端路由回首頁且不快取，帶雜湊的檔案長期快取', async () => {
    const page = await http().get('/teacher/exams').expect(200);
    expect(page.text).toContain('app');
    expect(page.headers['cache-control']).toBe('no-cache');
    expect(page.headers['x-frame-options']).toBe('SAMEORIGIN');
    const asset = await http().get('/assets/a.js').expect(200);
    expect(asset.headers['cache-control']).toContain('immutable');
  });

  it('API 照常運作，不存在的 API 不會回網頁', async () => {
    await http().get('/v1/health').expect(200, { status: 'ok', version: '0.1.0' });
    const missing = await http().get('/v1/nope').expect(404);
    expect(missing.text).not.toContain('<html>');
  });

  it('上傳轉給儲存空間，不帶出登入資料；其他路徑與過大的檔案不轉', async () => {
    const path = '/storage/v1/s3/bucket/a%20b.txt?X-Amz-Signature=abc%2F';
    await http().put(path).set('Content-Type', 'text/plain').set('Authorization', 'Bearer secret').send('hello').expect(200);
    expect(received).toEqual([
      { url: path, type: 'text/plain', host: expect.stringMatching(/^127\.0\.0\.1:/), auth: undefined, body: 'hello' },
    ]);
    await http().put('/storage/v1/s3/other/x').send('x').expect(404);
    const { port } = app.getHttpServer().address() as AddressInfo;
    const evil = `http://127.0.0.1:${port}/storage/v1/s3/bucket/`;
    for (const raw of [`${evil}x`, `${evil}../../../../x`, '/storage/v1/s3/bucket/../other/x', '/storage/v1/s3/bucket/%2e%2e/other/x']) {
      const status = await new Promise((done, fail) =>
        rawRequest({ host: '127.0.0.1', port, method: 'PUT', path: raw, headers: { 'content-length': 1 } }, (r) =>
          done(r.resume().statusCode),
        )
          .on('error', fail)
          .end('x'),
      );
      expect([raw, status]).toEqual([raw, 404]);
    }
    await http().put(path).set('Content-Length', String(21 * 1024 * 1024)).expect(413);
    expect(received).toHaveLength(1);
  });

  it('備份只給第一位老師', async () => {
    const register = (n: number) =>
      http()
        .post('/v1/auth/register')
        .send({ email: `bk${n}_${Date.now()}@test.dev`, password: 'teacher-pass-123', name: '教師' })
        .expect(201);
    await register(1);
    const second = (await register(2)).body.accessToken;
    await http().get('/v1/backup').expect(401);
    await http().get('/v1/backup').set('Authorization', `Bearer ${second}`).expect(403);
    const info = await http().get('/v1/discovery').expect(200);
    expect(info.body.features.includes('backup')).toBe(canBackup);
  });
});
