import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),
  STORAGE_PROVIDER: z.enum(['gcs', 'supabase', 'gdrive']).default('gcs'),
  SUPABASE_STORAGE_BUCKET: z.string().default('teamvault-private'),
  GOOGLE_DRIVE_CLIENT_ID: z.string().default(''),
  GOOGLE_DRIVE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_DRIVE_REFRESH_TOKEN: z.string().default(''),
  GOOGLE_DRIVE_FOLDER_ID: z.string().default(''),
  STREAM_SIGNING_SECRET: z.string().default(''),
  API_PUBLIC_URL: z.string().default(''),
  GCP_PROJECT_ID: z.string().default(''),
  GCS_BUCKET_NAME: z.string().default(''),
  GCS_REGION: z.string().default('asia-south1'),
  BOOTSTRAP_ADMIN_SECRET: z.string().default(''),
  BOOTSTRAP_ADMIN_EMAIL: z.string().default(''),
  BOOTSTRAP_ADMIN_NAME: z.string().default('TeamVault Admin'),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(raw?: NodeJS.ProcessEnv): AppConfig {
  if (!raw) {
    try {
      process.loadEnvFile();
    } catch {
      // Ignore missing .env file in Cloud Run / CI environments
    }
  }
  return envSchema.parse(raw ?? process.env);
}

export function getAllowedOrigins(frontendOrigin: string): string[] {
  return frontendOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
