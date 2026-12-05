import React from 'react';
import ReactDOM from 'react-dom/client';
import { ApolloProvider } from '@apollo/client/react';
import { Alert, Container, CssBaseline, ThemeProvider, createTheme } from '@mui/material';
import App from './App';
import { createApolloClient } from './apollo/client';

const organizationId =
  import.meta.env.VITE_ORGANIZATION_ID ??
  '00000000-0000-4000-8000-000000000001';
const projectId =
  import.meta.env.VITE_PROJECT_ID ?? '00000000-0000-4000-8000-000000000301';
const projectName = import.meta.env.VITE_PROJECT_NAME ?? 'Website Launch';
const token = import.meta.env.VITE_GRAPHQL_TOKEN ?? '';
const uri = import.meta.env.VITE_GRAPHQL_URL ?? 'http://localhost:4000/';

const theme = createTheme();
const root = ReactDOM.createRoot(document.getElementById('root')!);
const tokenConfigured = token.length > 0 && !token.startsWith('replace-with');

if (!tokenConfigured) {
  root.render(
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Container sx={{ py: 4 }}>
        <Alert severity="error">
          Missing or placeholder VITE_GRAPHQL_TOKEN. Run
          {' '}
          <code>npm run dev:token</code>
          {' '}
          and restart Vite.
        </Alert>
      </Container>
    </ThemeProvider>
  );
} else {
  const client = createApolloClient({ uri, token });

  root.render(
    <React.StrictMode>
      <ApolloProvider client={client}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <App
            organizationId={organizationId}
            projectId={projectId}
            projectName={projectName}
          />
        </ThemeProvider>
      </ApolloProvider>
    </React.StrictMode>
  );
}
