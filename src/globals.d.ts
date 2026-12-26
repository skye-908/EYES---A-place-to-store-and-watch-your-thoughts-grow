/** The app version from package.json, set at build time. */
declare const __APP_VERSION__: string;
/** EYES's own Google sign-in, if this build has one (vite.config.ts). */
declare const __GOOGLE_CLIENT__: { clientId: string; clientSecret: string } | null;
declare module 'pdfjs-dist/legacy/build/pdf.min.mjs' {
  export * from 'pdfjs-dist';
}
