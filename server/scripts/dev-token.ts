import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { signToken } from '../src/auth/jwt';

dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });
dotenv.config({ quiet: true });

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://app_owner:app_owner_dev@localhost:5432/app';

function argumentValue(name: string): string | null {
  const index = process.argv.indexOf(name);

  if (index === -1) {
    return null;
  }

  return process.argv[index + 1] ?? null;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('dev-token is not available in production');
  }

  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error('JWT_SECRET is required');
  }

  const email = argumentValue('--email');
  const userId = argumentValue('--user-id');

  if (!email && !userId) {
    throw new Error('Provide --email or --user-id');
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    const result = email
      ? await client.query<{ id: string; email: string }>(
          'SELECT id, email FROM users WHERE lower(email) = lower($1)',
          [email]
        )
      : await client.query<{ id: string; email: string }>(
          'SELECT id, email FROM users WHERE id = $1',
          [userId]
        );

    if (!result.rows[0]) {
      throw new Error('User not found');
    }

    console.log(signToken(result.rows[0].id, secret));
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
