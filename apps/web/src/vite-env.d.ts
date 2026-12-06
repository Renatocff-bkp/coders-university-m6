/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base da API interna (padrão `/api`, com proxy do Vite). Nunca coloque segredos em `VITE_*`. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// O locale só registra o idioma no cronstrue (efeito colateral).
declare module 'cronstrue/locales/pt_BR';
