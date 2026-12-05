import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { signToken } from '../src/auth/jwt';

dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });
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

  const requestedEmail = argumentValue('--email');
  const userId = argumentValue('--user-id');
  const email = requestedEmail ?? (userId ? null : 'member@example.com');
  const writeWebEnv = process.argv.includes('--write-web-env');

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    if (process.argv.includes('--all')) {
      const rows = await client.query<{
        user_id: string;
        email: string;
        organization_name: string;
        role: string;
        removed_at: Date | null;
      }>(
        `SELECT
           u.id AS user_id,
           u.email,
           o.name AS organization_name,
           m.role,
           m.removed_at
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         JOIN organizations o ON o.id = m.organization_id
         ORDER BY o.name, u.email`
      );

      for (const row of rows.rows) {
        const status = row.removed_at ? ' (removed)' : '';
        console.log(
          `${row.email}\t${row.organization_name}\t${row.role}${status}\t${signToken(row.user_id, secret)}`
        );
      }

      return;
    }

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

    const token = signToken(result.rows[0].id, secret);

    if (writeWebEnv) {
      const webEnvPath = path.resolve(__dirname, '../../web/.env');
      const tokenLine = `VITE_GRAPHQL_TOKEN=${token}`;
      const current = existsSync(webEnvPath)
        ? readFileSync(webEnvPath, 'utf8')
        : '';
      const next = /^VITE_GRAPHQL_TOKEN=.*$/m.test(current)
        ? current.replace(/^VITE_GRAPHQL_TOKEN=.*$/m, tokenLine)
        : `${current.trimEnd()}\n${tokenLine}\n`;

      writeFileSync(webEnvPath, next);
      console.error(`Updated ${webEnvPath}`);
    }

    console.log(token);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
