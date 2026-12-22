import {
  signupSchema,
  loginSchema,
} from '../validators/auth.validator.js';

import {
  signup,
  login,
} from '../services/auth.service.js';

import { HttpError } from '../utils/httpError.js';

export async function signupController(
  req,
  res,
  next
) {
  try {
    const result = signupSchema.safeParse(req.body);

    if (!result.success) {
      throw new HttpError(
        400,
        'Invalid signup data'
      );
    }

    const response = await signup(result.data);

    return res.status(201).json(response);
  } catch (error) {
    return next(error);
  }
}

export async function loginController(
  req,
  res,
  next
) {
  try {
    const result = loginSchema.safeParse(req.body);

    if (!result.success) {
      throw new HttpError(
        400,
        'Invalid login data'
      );
    }

    const response = await login(result.data);

    return res.status(200).json(response);
  } catch (error) {
    return next(error);
  }
}