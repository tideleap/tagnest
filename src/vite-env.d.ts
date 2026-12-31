/// <reference types="vite/client" />

/** App version from package.json, injected at build time (vite.config.ts). */
declare const __APP_VERSION__: string;
/** Full git commit SHA of the build, injected at build time (vite.config.ts). */
declare const __APP_COMMIT__: string;
