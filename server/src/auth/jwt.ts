import type { IncomingMessage } from 'node:http';
import jwt, { type SignOptions } from 'jsonwebtoken';

export function signToken(
  userId: string,
  secret: string,
  expiresIn: SignOptions['expiresIn'] = '1h'
): string {
  return jwt.sign({ sub: userId }, secret, {
    algorithm: 'HS256',
    expiresIn
  });
}

export function verifyToken(token: string, secret: string): string | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });

    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      return null;
    }

    return payload.sub;
  } catch {
    return null;
  }
}

export function getBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;

  if (!header) {
    return null;
  }

  const value = Array.isArray(header) ? header[0] : header;

  if (!value?.startsWith('Bearer ')) {
    return null;
  }

  const token = value.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}
