import { z } from 'zod';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .email();

const passwordSchema = z
  .string()
  .min(8, 'Password must contain at least 8 characters')
  .refine(
    (value) =>
      Buffer.byteLength(value, 'utf8') <= 72,
    'Password must not exceed 72 bytes'
  );

export const signupSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(100),

    email: emailSchema,

    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,

    password: z
      .string()
      .min(1)
      .refine(
        (value) =>
          Buffer.byteLength(value, 'utf8') <= 72,
        'Invalid password'
      ),
  })
  .strict();