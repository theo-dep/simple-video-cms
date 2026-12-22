import { afterEach } from 'vitest';
import { act, cleanup } from '@testing-library/preact';
import '@testing-library/jest-dom/vitest';

if (typeof window !== 'undefined' && !window.__ENV__) {
  window.__ENV__ = {
    websiteName: 'Simple Video CMS',
  };
}

afterEach(() => {
  // Preact 11 defers useEffect cleanups: flush them before jsdom is torn down.
  if (typeof document !== 'undefined') act(() => cleanup());
});
