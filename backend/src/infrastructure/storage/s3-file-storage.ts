import { extname } from 'node:path';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl as awsGetSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { FileStorage, PresignedUrl } from './file-storage.interface';

/** 下載時的檔案類型只看副檔名：上傳者自己報的類型不可信，假的 PDF 會被當成網頁執行。 */
const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

/**
 * MinIO（S3 相容）實作。presign 是本地計算（sigv4），不需服務在線；
 * ensureBucket 才需要 MinIO 可達，失敗只警告——測試環境沒有 MinIO 也能跑。
 */
@Injectable()
export class S3FileStorage implements FileStorage, OnModuleInit {
  private readonly logger = new Logger(S3FileStorage.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicUrl: string | undefined;
  private readonly uploadUrl: string | undefined;

  constructor(config: ConfigService) {
    this.bucket = config.get<string>('MINIO_BUCKET') ?? 'ees-attachments';
    this.publicUrl = config.get<string>('MINIO_PUBLIC_URL');
    this.uploadUrl = config.get<string>('MINIO_UPLOAD_URL') ?? this.publicUrl;
    this.client = new S3Client({
      endpoint: config.get<string>('MINIO_ENDPOINT') ?? 'http://localhost:9000',
      region: config.get<string>('MINIO_REGION') ?? 'us-east-1',
      credentials: {
        accessKeyId: config.get<string>('MINIO_ACCESS_KEY') ?? 'minioadmin',
        secretAccessKey: config.get<string>('MINIO_SECRET_KEY') ?? 'minioadmin',
      },
      forcePathStyle: true, // MinIO 必需
      // 否則 SDK 會替「空內容」算 checksum 簽進上傳網址，真正上傳時就對不上
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  }

  async onModuleInit(): Promise<void> {
    const ok = await this.ensureBucket();
    if (!ok) {
      this.logger.warn('MinIO 不可達：上傳/下載 URL 仍可簽發，但實際 PUT/GET 會失敗');
    }
  }

  async ensureBucket(): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        return true;
      } catch (error) {
        this.logger.error(`bucket 初始化失敗：${String(error)}`);
        return false;
      }
    }
  }

  async presignPut(key: string, expiresInSec: number): Promise<PresignedUrl> {
    const url = await awsGetSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: expiresInSec },
    );
    return { url: this.toPublicUrl(url, this.uploadUrl), expiresAt: new Date(Date.now() + expiresInSec * 1000) };
  }

  async presignGet(key: string, expiresInSec: number, filename: string): Promise<PresignedUrl> {
    const url = await awsGetSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: CONTENT_TYPES[extname(key).toLowerCase()] ?? 'application/octet-stream',
        ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
      }),
      { expiresIn: expiresInSec },
    );
    return { url: this.toPublicUrl(url, this.publicUrl), expiresAt: new Date(Date.now() + expiresInSec * 1000) };
  }

  /** 內部主機名（minio:9000）瀏覽器連不到，換成對外位址；反向代理需把 Host 還原成內部位址，簽章才會對。 */
  private toPublicUrl(url: string, base: string | undefined): string {
    if (!base) return url;
    const { pathname, search } = new URL(url);
    return `${base.replace(/\/+$/, '')}${pathname}${search}`;
  }

  async getObject(key: string): Promise<Uint8Array> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) {
      throw new Error(`storage object empty: ${key}`);
    }
    return bytes;
  }

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
