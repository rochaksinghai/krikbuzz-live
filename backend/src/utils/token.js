import jwt from 'jsonwebtoken';

import { env } from '../config/env.js';

const TOKEN_ISSUER = 'krikbuzz-live';
const TOKEN_AUDIENCE = 'krikbuzz-live-api';

export function generateToken(user) {
  return jwt.sign(
    {},
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      subject: String(user.id),
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
      expiresIn: env.JWT_EXPIRY,
    }
  );
}

export function verifyToken(token) {
  return jwt.verify(
    token,
    env.JWT_SECRET,
    {
      algorithms: ['HS256'],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
    }
  );
}