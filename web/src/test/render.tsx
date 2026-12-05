import type { ReactElement } from 'react';
import { ApolloProvider } from '@apollo/client/react';
import { render } from '@testing-library/react';
import { createApolloClient } from '../apollo/client';
import { GRAPHQL_URL } from './mocks/handlers';

export function renderWithApollo(ui: ReactElement) {
  const client = createApolloClient({
    uri: GRAPHQL_URL,
    token: 'test-token'
  });

  return {
    client,
    ...render(<ApolloProvider client={client}>{ui}</ApolloProvider>)
  };
}
