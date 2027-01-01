import type { ApiKeyScope, User } from '../../shared/types';

export interface Env {
  DB: D1Database;
  /** HMAC secret for access tokens. Set via `wrangler pages secret put`. */
  JWT_SECRET?: string;
  /**
   * System var injected by Cloudflare Pages ("1" on every deployment, absent
   * in `wrangler pages dev` and unit tests). Used to refuse insecure secret
   * fallbacks outside local development.
   */
  CF_PAGES?: string;
  /**
   * Deployment metadata injected by Cloudflare Pages at runtime alongside
   * CF_PAGES. Surfaced by `/api/health` so the About panel can show exactly
   * which commit is live. Absent in local dev and unit tests.
   */
  CF_PAGES_COMMIT_SHA?: string;
  CF_PAGES_BRANCH?: string;
  /** Overrides the PBKDF2 cost; see auth.ts for the trade-off. */
  PBKDF2_ITERATIONS?: string;
  /** Set to "true" to reject new registrations on a private instance. */
  DISABLE_SIGNUP?: string;
  /**
   * Optional allowlist for open-but-gated registration: comma-separated exact
   * emails (case-insensitive) or domain wildcards ("*@example.com"). Empty or
   * unset leaves registration fully open. Ignored when DISABLE_SIGNUP=true.
   */
  ALLOWED_EMAILS?: string;
  /**
   * Optional invite-code gate. When set, registration requires a matching
   * `inviteCode` in the POST body (constant-time compared). A single shared
   * secret is simpler to operate than an email allowlist when the instance is
   * mostly private but a handful of people need accounts. Empty or unset
   * disables the gate. Can be combined with ALLOWED_EMAILS.
   */
  INVITE_CODE?: string;
  /**
   * Optional allowlist of cross-origin origins permitted to call the API
   * (browser extensions, companion web apps, the CLI over fetch). Comma- or
   * space-separated exact `https://...` origins. The request's `Origin` is
   * echoed back only when it matches this list (or is same-origin); any other
   * origin receives no CORS header and therefore cannot read the response.
   * Empty/unset disables cross-origin access (same-origin only).
   */
  ALLOWED_ORIGINS?: string;
  /**
   * Optional edge cache for public share pages. Absent in local dev and on
   * deployments that skip the binding; every read path degrades to D1.
   */
  SHARE_CACHE?: KVNamespace;
  /**
   * Optional per-URL cache of AI tagging results (P1-2). Absent in local dev
   * and on deployments that skip the binding; the engine degrades to always
   * calling the model. Keyed by URL + prompt version + model.
   */
  AI_CACHE?: KVNamespace;
  /**
   * R2 bucket holding generated website snapshots. Absent in local dev and on
   * deployments that skip the binding; the snapshot pipeline degrades to a
   * plain (no-snapshot) bookmark when it is missing.
   */
  SNAPSHOT_BUCKET?: R2Bucket;
  /**
   * Optional Cloudflare Browser Run binding (`browser` in wrangler.toml).
   * When present and SNAPSHOT_API_URL is unset, snapshots are captured
   * self-hosted on Cloudflare's network via `env.BROWSER.quickAction(...)` —
   * no third party, no API key. Requires compatibility_date >= 2026-03-24.
   */
  BROWSER?: BrowserRun;
  /**
   * Base URL of a third-party screenshot API used to generate a snapshot
   * image. Optional — when set it takes priority over Browser Run. Supports a
   * `{url}` token that is replaced with the (encoded) target URL. After a
   * dashboard change, a FRESH deploy is required for Pages to bind it (env
   * vars are applied per-deployment).
   */
  SNAPSHOT_API_URL?: string;
  /**
   * Optional auth secret sent as `Authorization: Bearer <key>` to the snapshot
   * API. Absent when the service needs no auth.
   */
  SNAPSHOT_API_KEY?: string;
  /** Minimum severity emitted by the structured logger (default 'info'). */
  LOG_LEVEL?: string;
  /**
   * Hosted-AI credential for the managed tier. When set, Pro/Team accounts
   * with credits can run inference without supplying their own key (Phase A of
   * the billing scaffold). Absent ⇒ managed AI is unavailable and every user
   * falls back to bring-your-own-key. Set via `wrangler pages secret put`.
   */
  MANAGED_AI_KEY?: string;
  /**
   * Model served by the managed tier (default 'gpt-4o-mini'). OpenAI-compatible.
   */
  MANAGED_AI_MODEL?: string;
  /**
   * Optional base URL for the managed tier (OpenAI-compatible gateway). When
   * empty, the standard OpenAI endpoint is used. Lets an operator point
   * managed inference at a self-hosted or regional model.
   */
  MANAGED_AI_BASE_URL?: string;
  /**
   * Optional JSON object merged into every managed-tier request body, for
   * gateway-specific tuning. Example: `{"enable_thinking":false}` disables the
   * internal reasoning pass of thinking models (measured ~23x token savings on
   * the uupt gateway). Ignored when absent or malformed.
   */
  MANAGED_AI_EXTRA_BODY?: string;
  /**
   * Gate for the operator admin API (`POST /api/admin/grant-pro-trial`). Set
   * via `wrangler pages secret put`; absent ⇒ the admin endpoints refuse with
   * 503 so a misconfigured instance never exposes an open grant path.
   */
  ADMIN_TOKEN?: string;
  /**
   * Shared secret guarding the internal scheduler endpoint `POST /api/jobs/tick`
   * (FE-1). Callers (a scheduled Worker or an external cron) send it as
   * `x-scheduler-key`. Absent ⇒ the endpoint refuses with 503 so an
   * unconfigured instance never exposes a public trigger. Set via
   * `wrangler pages secret put SCHEDULER_SECRET`.
   */
  SCHEDULER_SECRET?: string;
  /**
   * Per-partition model-call budget (ms) for the AI organise runner. The runner
   * creates one `AbortSignal` per partition from this value and merges it with
   * each call's `REQUEST_TIMEOUT_MS`, guaranteeing a single slice can never outlive
   * the Cloudflare Pages Functions ~30s wall-clock. Defaults to 25s (see run.ts)
   * when unset; keep it below the client's 28s partition deadline.
   */
  TN_PARTITION_BUDGET_MS?: string;
}

/** Populated by the API middleware once a request is authenticated. */
export interface RequestData extends Record<string, unknown> {
  user?: User;
  userId?: string;
  /** Present only when the caller authenticated with a personal access key. */
  apiKeyId?: string;
  apiKeyScopes?: ApiKeyScope[];
}

export type Ctx = EventContext<Env, string, RequestData>;

/**
 * True only on live Cloudflare Pages deployments: the platform injects
 * `CF_PAGES=1` into every deployment's env, while `wrangler pages dev` and
 * unit tests leave it absent. Security-sensitive fallbacks (e.g. the dev
 * JWT secret) must refuse to engage when this is true.
 */
export function isDeployedPages(env: Env): boolean {
  return env.CF_PAGES === '1';
}
