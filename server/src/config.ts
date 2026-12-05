import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
dotenv.config({ quiet: true });

export const config = {
  port: Number(process.env.PORT ?? '4000'),
  appDatabaseUrl:
    process.env.APP_DATABASE_URL ??
    'postgres://app_user:app_user_dev@localhost:5432/app',
  jwtSecret: process.env.JWT_SECRET ?? ''
};

export function requireJwtSecret(): string {
  if (!config.jwtSecret) {
    throw new Error('JWT_SECRET is required');
  }

  return config.jwtSecret;
}
