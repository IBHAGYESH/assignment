import { ApolloClient, InMemoryCache } from '@apollo/client';
import { HttpLink } from '@apollo/client/link/http';

export interface ApolloClientOptions {
  uri: string;
  token?: string | null;
}

export function createApolloClient({
  uri,
  token
}: ApolloClientOptions): ApolloClient {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({
      uri,
      headers: token
        ? {
            authorization: `Bearer ${token}`
          }
        : {}
    })
  });
}
