/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GRAPHQL_URL?: string;
  readonly VITE_GRAPHQL_TOKEN?: string;
  readonly VITE_ORGANIZATION_ID?: string;
  readonly VITE_PROJECT_ID?: string;
  readonly VITE_PROJECT_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
