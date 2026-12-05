import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ApolloServer, type ApolloServerPlugin } from '@apollo/server';
import type { GraphQLContext } from './context';
import resolvers from './resolvers';

const typeDefs = readFileSync(path.join(__dirname, 'schema.graphql'), 'utf8');

const cleanupPlugin: ApolloServerPlugin<GraphQLContext> = {
  async requestDidStart() {
    let hadErrors = false;

    return {
      async didEncounterErrors() {
        hadErrors = true;
      },
      async willSendResponse({ contextValue }) {
        if (contextValue) {
          await contextValue.cleanup(!hadErrors);
        }
      }
    };
  }
};

export function createApolloServer(): ApolloServer<GraphQLContext> {
  return new ApolloServer<GraphQLContext>({
    typeDefs,
    resolvers,
    plugins: [cleanupPlugin]
  });
}
