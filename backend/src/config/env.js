import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the appropriate root environment file.
const isTest = process.env.NODE_ENV === 'test';

const envPath = fileURLToPath(
  new URL(
    isTest ? '../../../.env.test' : '../../../.env',
    import.meta.url
  )
);

dotenv.config({
  path: envPath,
  quiet: true,
});

const envSchema = z.object({
  PUSH_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  VAPID_SUBJECT: z
    .string()
    .default(''),

  VAPID_PUBLIC_KEY: z
    .string()
    .default(''),

  VAPID_PRIVATE_KEY: z
    .string()
    .default(''),

  REDIS_URL: z
    .string()
    .trim()
    .default('')
    .refine((value) => {
      if (!value) return true;

      try {
        const url = new URL(value);

        return (
          ['redis:', 'rediss:'].includes(url.protocol) &&
          Boolean(url.hostname)
        );
      } catch {
        return false;
      }
    }, 'Invalid Redis URL'),

  REDIS_CHANNEL: z
    .string()
    .regex(/^[a-zA-Z0-9:_-]{1,120}$/)
    .default('krikbuzz:match-events:v1'),

  SIMULATOR_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  AI_QA_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  AI_COMMENTARY_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(250)
    .max(300000)
    .default(30000),

  AI_COMPACT_COMMENTARY_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  AI_COMMENTARY_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  AI_PROVIDER: z
    .literal('gemini')
    .default('gemini'),

  GEMINI_API_KEY: z
    .string()
    .trim()
    .default(''),

  GEMINI_MODEL: z
    .string()
    .regex(/^[a-zA-Z0-9._-]+$/)
    .default('gemini-3.5-flash-lite'),

  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(5000),

  DATABASE_URL: z
    .string()
    .url()
    .refine(
      (value) =>
        value.startsWith('postgresql://') ||
        value.startsWith('postgres://'),
      'DATABASE_URL must be a PostgreSQL URL'
    ),

  JWT_SECRET: z
    .string()
    .min(64),

  JWT_EXPIRY: z
    .enum(['15m', '30m', '1h', '6h', '12h', '1d'])
    .default('1d'),

  CORS_ORIGIN: z
    .string()
    .url()
    .default('http://localhost:5173'),

  DEMO_MATCH_ID: z
    .literal('demo')
    .default('demo'),

  BALL_INTERVAL_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(3000)
    .default(3000),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  const invalidFields = result.error.issues
    .map((issue) => issue.path.join('.'))
    .join(', ');

  throw new Error(
    `Invalid environment configuration: ${invalidFields}`
  );
}

// Prevent tests from accessing non-test databases.
if (result.data.NODE_ENV === 'test') {
  const databaseUrl = new URL(
    result.data.DATABASE_URL
  );

  const databaseName = decodeURIComponent(
    databaseUrl.pathname.slice(1)
  );

  const allowedHosts = [
    'localhost',
    '127.0.0.1',
    '[::1]',
  ];

  if (
    databaseName !== 'krikbuzz_live_test' ||
    !allowedHosts.includes(databaseUrl.hostname)
  ) {
    throw new Error(
      'Unsafe test database configuration'
    );
  }
}

export const env = Object.freeze(result.data);
