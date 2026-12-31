/// <reference types="vite/client" />

/** Semantic app version (shared/build.ts APP_VERSION), injected at build time. */
declare const __APP_VERSION__: string;
/** Build marker of this bundle (shared/build.ts BUILD_VERSION), injected at build time. */
declare const __APP_BUILD__: string;
/** Full git commit SHA of the build, injected at build time (vite.config.ts). */
declare const __APP_COMMIT__: string;
