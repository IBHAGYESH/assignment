import type { CodegenConfig } from '@graphql-codegen/cli';

const config: CodegenConfig = {
  schema: '../server/src/graphql/schema.graphql',
  documents: ['src/graphql/**/*.graphql'],
  generates: {
    'src/generated/graphql.ts': {
      plugins: [
        { 'typescript-operations': { onlyOperationTypes: true } },
        { 'typed-document-node': {} }
      ],
      config: {
        maybeValue: 'T | null',
        scalars: {
          DateTime: 'string',
          Date: 'string'
        }
      }
    }
  }
};

export default config;
