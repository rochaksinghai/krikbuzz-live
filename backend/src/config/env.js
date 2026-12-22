import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the root environment file independently
// of the current working directory.
const envPath = fileURLToPath(
  new URL('../../../.env', import.meta.url)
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

export const env = Object.freeze(result.data);