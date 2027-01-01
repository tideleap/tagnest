/**
 * Build identity shared by the frontend bundle, the Pages Functions runtime
 * and the tests — so the About panel compares "what this page is running"
 * with "what the server is running" using the exact same strings.
 */

/**
 * Semantic application version shown as 应用版本. Kept in sync with
 * package.json (asserted by tests/build-identity.test.ts); bump the minor
 * for a feature release, the patch for a fix-only release.
 */
export const APP_VERSION = '1.4.2';

/**
 * Build marker surfaced by `/api/health` (`build`) AND baked into the
 * frontend bundle (`__APP_BUILD__`). Bumped on each deploy that must be
 * distinguishable: because it is committed ON TOP of the change under test,
 * a live marker proves that change (and everything before it) is live.
 */
export const BUILD_VERSION = '2027-01-01-auto-organize-v3-2';
