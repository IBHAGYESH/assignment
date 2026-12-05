import { startStandaloneServer } from '@apollo/server/standalone';
import request from 'supertest';
import { createDb, createPool } from '../../src/db/kysely';
import { createContext } from '../../src/graphql/context';
import { createApolloServer } from '../../src/graphql/server';
import { APP_DATABASE_URL, ensureMigrations } from './db';

export interface TestServer {
  url: string;
  jwtSecret: string;
  queryLog: string[];
  close(): Promise<void>;
}

export async function startTestServer(): Promise<TestServer> {
  await ensureMigrations();

  const queryLog: string[] = [];
  const pool = createPool(APP_DATABASE_URL);
  const db = createDb(pool, (event) => {
    if (event.level === 'query') {
      queryLog.push(event.query.sql);
    }
  });
  const jwtSecret = 'test-secret';
  const apollo = createApolloServer();
  const { url } = await startStandaloneServer(apollo, {
    listen: { port: 0 },
    context: async ({ req }) => createContext({ req, db, jwtSecret })
  });

  return {
    url,
    jwtSecret,
    queryLog,
    async close() {
      await apollo.stop();
      await db.destroy();
    }
  };
}

export function graphqlRequest(
  url: string,
  token: string | null,
  query: string,
  variables: Record<string, unknown> = {}
) {
  const req = request(url).post('/').send({ query, variables });
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
}

