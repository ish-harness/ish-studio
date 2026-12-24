/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ISH_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
