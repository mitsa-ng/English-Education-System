import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger as PinoLogger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { serveWeb } from './serve-web';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });

  app.useLogger(app.get(PinoLogger));
  const config = app.get(ConfigService);
  const webRoot = config.get<string>('WEB_ROOT');
  if (webRoot) {
    serveWeb(app, webRoot, config.getOrThrow<string>('MINIO_ENDPOINT'), config.getOrThrow<string>('MINIO_BUCKET'));
  }
  configureApp(app);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('英語教師教室管理與學習輔助系統 API')
    .setVersion(process.env.SOFTWARE_VERSION ?? '0.1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  const port = Number(process.env.PORT) || 3000;
  await app.listen(port, '0.0.0.0');
  new Logger('Bootstrap').log(`API listening on :${port} (prefix /v1, swagger /docs)`);
}

void bootstrap();
