import { act, cleanup, renderHook } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';

import { useTitle } from '../hook/useTitle.js';
import { websiteName } from '../store/env.js';

describe('useTitle', () => {
  const originalTitle = document.title;

  afterEach(() => {
    // Preact 11 defers useEffect cleanups via requestAnimationFrame: unmount inside
    // act() so cleanups flush synchronously instead of leaking into the next test.
    act(() => cleanup());
    document.title = originalTitle;
    websiteName.value = 'Simple Video CMS';
  });

  it('sets document title with page title and website name', () => {
    renderHook(() => useTitle('Dashboard'));
    expect(document.title).toBe('Dashboard | Simple Video CMS');
  });

  it('sets document title to website name only when title is empty', () => {
    renderHook(() => useTitle(''));
    expect(document.title).toBe('Simple Video CMS');
  });

  it('sets document title to website name only when title is falsy', () => {
    renderHook(() => useTitle(null));
    expect(document.title).toBe('Simple Video CMS');
  });

  it('restores previous document title on unmount', () => {
    document.title = 'Previous Page';
    const { unmount } = renderHook(() => useTitle('Temp'));
    expect(document.title).toBe('Temp | Simple Video CMS');
    act(() => unmount());
    expect(document.title).toBe('Previous Page');
  });

  it('updates title when the title prop changes', () => {
    const { rerender } = renderHook(({ title }) => useTitle(title), { initialProps: { title: 'First' } });
    expect(document.title).toBe('First | Simple Video CMS');
    rerender({ title: 'Second' });
    expect(document.title).toBe('Second | Simple Video CMS');
  });

  it('uses custom website name from env store', () => {
    websiteName.value = 'My Custom CMS';
    renderHook(() => useTitle('Page'));
    expect(document.title).toBe('Page | My Custom CMS');
  });
});
