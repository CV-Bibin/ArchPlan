/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GROQ_API_KEY?: string;
  readonly VITE_GROQ_MODEL?: string;
  readonly VITE_GROQ_FALLBACK_MODEL?: string;
  readonly VITE_AI_BASE_URL?: string;
  readonly VITE_DEFAULT_ARCHITECT_NAME?: string;
  readonly VITE_DEFAULT_LICENSE_NO?: string;

  // Firebase Cloud Save Credentials
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_COLLECTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
