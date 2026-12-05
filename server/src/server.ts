import { startStandaloneServer } from '@apollo/server/standalone';
import { config, requireJwtSecret } from './config';
import { createDb, createPool } from './db/kysely';
import { createContext } from './graphql/context';
import { createApolloServer } from './graphql/server';

async function main(): Promise<void> {
  const pool = createPool(config.appDatabaseUrl);
  const db = createDb(pool);
  const apollo = createApolloServer();
  const jwtSecret = requireJwtSecret();

  const { url } = await startStandaloneServer(apollo, {
    listen: { port: config.port },
    context: async ({ req }) => createContext({ req, db, jwtSecret })
  });

  console.log(`GraphQL server ready at ${url}`);

  const shutdown = async (): Promise<void> => {
    await apollo.stop();
    await db.destroy();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
