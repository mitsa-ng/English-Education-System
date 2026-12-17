import { z } from 'zod';

/**
 * 環境變數 schema：啟動時驗證，缺漏或格式錯誤直接拒絕啟動
 * （condition check upfront——不讓帶著壞設定上線）。
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET 需至少 32 字元'),
  JWT_ACCESS_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  /** 前端建置檔的資料夾；設定後由 backend 直接提供網頁（單一服務部署）。 */
  WEB_ROOT: z.string().optional(),
  // discovery 資訊
  // 空白時用站長（第一位老師）的名字
  SERVER_NAME: z.string().default(''),
  TEACHER_NAME: z.string().default(''),
  SCHOOL: z.string().default(''),
  SERVER_DESCRIPTION: z.string().default(''),
  /** 發版時寫進映像檔；0.1.0 代表自己建置的。 */
  SOFTWARE_VERSION: z.string().default('0.1.0'),
  /** Render 自動提供。 */
  RENDER_SERVICE_ID: z.string().optional(),
  /** Render 的 Deploy Hook 網址；設定後站長可以在網頁按按鈕更新。 */
  RENDER_DEPLOY_HOOK: z.string().optional(),
  /** 一站一位老師：第一位註冊後就關閉老師註冊。學校共用一站時設 true。 */
  ALLOW_TEACHER_SIGNUP: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  // MinIO（S3 相容）檔案儲存；預設對應 compose 內部服務
  MINIO_ENDPOINT: z.string().default('http://localhost:9000'),
  /** 瀏覽器上傳／下載用的對外位址；`/` 表示與網站同源（由反向代理轉發）。未設則直接用 MINIO_ENDPOINT。 */
  MINIO_PUBLIC_URL: z.string().optional(),
  /** 只有上傳要走的對外位址；未設則與 MINIO_PUBLIC_URL 相同。 */
  MINIO_UPLOAD_URL: z.string().optional(),
  MINIO_ACCESS_KEY: z.string().default('minioadmin'),
  MINIO_SECRET_KEY: z.string().default('minioadmin'),
  MINIO_BUCKET: z.string().default('ees-attachments'),
  MINIO_REGION: z.string().default('us-east-1'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`環境變數驗證失敗：\n${issues}`);
  }
  return parsed.data;
}
