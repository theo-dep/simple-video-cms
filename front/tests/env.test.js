import { afterEach, describe, expect, it, vi } from 'vitest';

const originalEnv = window.__ENV__;

afterEach(() => {
  window.__ENV__ = originalEnv;
});

describe('env store', () => {
  it('uses the configured website name', async () => {
    vi.resetModules();
    window.__ENV__ = { websiteName: 'My Tube' };

    const { websiteName } = await import('../store/env.js');

    expect(websiteName.value).toBe('My Tube');
  });

  it('falls back to the default website name', async () => {
    vi.resetModules();
    window.__ENV__ = {};

    const { websiteName } = await import('../store/env.js');

    expect(websiteName.value).toBe('Simple Video CMS');
  });
});
