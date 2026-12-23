import { z } from 'zod';

import {
  listMatches,
  getMatch,
  getMatchBalls,
} from '../services/match.service.js';

import {
  HttpError,
} from '../utils/httpError.js';

const matchIdSchema = z.string()
  .min(1)
  .max(50)
  .regex(/^[a-zA-Z0-9_-]+$/);

const sinceSchema = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .refine(
    (value) =>
      Number.isSafeInteger(value) &&
      value >= 0 &&
      value <= 2147483647
  );

const limitSchema = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .refine(
    (value) =>
      Number.isSafeInteger(value) &&
      value >= 1 &&
      value <= 1000
  );

export function validateMatchId(value) {
  const parsed =
    matchIdSchema.safeParse(value);

  if (!parsed.success) {
    throw new HttpError(
      400,
      'Invalid match ID'
    );
  }

  return parsed.data;
}

export async function listMatchesController(
  req,
  res,
  next
) {
  try {
    const matches = await listMatches();

    return res.status(200).json({
      matches,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getMatchController(
  req,
  res,
  next
) {
  try {
    const matchId = validateMatchId(
      req.params.id
    );

    const match = await getMatch(
      matchId
    );

    return res.status(200).json({
      match,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getMatchBallsController(
  req,
  res,
  next
) {
  try {
    const matchId = validateMatchId(
      req.params.id
    );

    const parsed = sinceSchema.safeParse(
      req.query.since ?? '0'
    );

    if (!parsed.success) {
      throw new HttpError(
        400,
        'Invalid sequence cursor'
      );
    }

    let limit = null;

    if (req.query.limit !== undefined) {
      const parsedLimit = limitSchema.safeParse(
        req.query.limit
      );

      if (!parsedLimit.success) {
        throw new HttpError(
          400,
          'Invalid ball history limit'
        );
      }

      limit = parsedLimit.data;
    }

    const balls = await getMatchBalls(
      matchId,
      parsed.data,
      limit
    );

    return res.status(200).json({
      balls,
    });
  } catch (error) {
    return next(error);
  }
}