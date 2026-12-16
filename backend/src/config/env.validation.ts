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
  // discovery 資訊
  SERVER_NAME: z.string().default('我的英語教室'),
  TEACHER_NAME: z.string().default(''),
  SCHOOL: z.string().default(''),
  SERVER_DESCRIPTION: z.string().default(''),
  SOFTWARE_VERSION: z.string().default('0.1.0'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  // MinIO（S3 相容）檔案儲存；預設對應 compose 內部服務
  MINIO_ENDPOINT: z.string().default('http://localhost:9000'),
  /** 瀏覽器上傳／下載用的對外位址；`/` 表示與網站同源（由反向代理轉發）。未設則直接用 MINIO_ENDPOINT。 */
  MINIO_PUBLIC_URL: z.string().optional(),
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
