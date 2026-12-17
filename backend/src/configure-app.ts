import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

/**
 * 應用級設定（main.ts 與 e2e 測試共用，單一真相）：
 * prefix、驗證 pipe、安全標頭與 cookie 解析。
 */
export function configureApp(app: INestApplication): void {
  // 預設 100 KB，裝不下 200 題的中文考卷
  (app as NestExpressApplication).useBodyParser('json', { limit: '2mb' });
  app.use(helmet());
  app.use(cookieParser());
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
}
