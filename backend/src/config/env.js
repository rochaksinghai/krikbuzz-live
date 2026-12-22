import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the root environment file independently
// of the current working directory.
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
