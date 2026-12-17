import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';

/** 附件的存放路徑；原檔名只存資料庫，因為有些儲存服務（Supabase）不收中文路徑。 */
export function newAttachmentKey(filename: string): string {
  return `attachments/${randomUUID()}${extname(filename).toLowerCase()}`;
}

/**
 * 檔案儲存邊界（keep external behind boundary）：
 * modules 只依賴此介面；實作（MinIO/S3）由 DI 注入。
 */
export interface PresignedUrl {
  url: string;
  expiresAt: Date;
}

export interface FileStorage {
  /** 確認 bucket 可用（啟動時呼叫；不可用僅警告，不阻斷啟動）。 */
  ensureBucket(): Promise<boolean>;
  /** 產生直接上傳 URL（PUT）。 */
  presignPut(key: string, expiresInSec: number): Promise<PresignedUrl>;
  /** 產生直接下載 URL（GET）；filename 是另存時的檔名。 */
  presignGet(key: string, expiresInSec: number, filename: string): Promise<PresignedUrl>;
  /** 直接讀取物件（sidecar 分析輸入用）。 */
  getObject(key: string): Promise<Uint8Array>;
  /** 直接寫入物件（標註 PDF 回存用）。 */
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** 刪除物件（教材檔案移除用）；物件不存在視為成功。 */
  deleteObject(key: string): Promise<void>;
}
