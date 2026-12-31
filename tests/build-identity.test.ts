import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_VERSION, BUILD_VERSION } from '../shared/build';

describe('build identity (shared/build.ts)', () => {
  it('keeps package.json version in sync with APP_VERSION', () => {
    const pkg = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { version?: string };
    expect(pkg.version).toBe(APP_VERSION);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('uses a date-prefixed, readable build marker', () => {
    expect(BUILD_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/);
  });
});
