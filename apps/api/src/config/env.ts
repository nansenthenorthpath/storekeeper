import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().startsWith('postgres'),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('12h'),
  PORT: z.coerce.number().int().min(0).default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8080'),
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  DEMO_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  REDIS_URL: z.string().url().optional(),
  SMTP_URL: z.string().url().default('smtp://localhost:1025'),
  DIGEST_EVERY_MS: z.coerce.number().int().min(1000).default(3_600_000),
  MAIL_FROM: z.string().min(3).default('storekeeper@storekeeper.local'),
  DEMO_EMAIL_DOMAIN: z.string().min(1).default('storekeeper.local'),
});

export type Env = z.infer<typeof schema>;
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid configuration: ${problems}`);
  }
  return result.data;
}
