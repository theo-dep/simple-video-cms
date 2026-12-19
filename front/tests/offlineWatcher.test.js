import { act, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const replayBookmarksMock = vi.fn();

vi.mock('../store/wb.js', () => ({
  swApi: {
    replayBookmarks: (...args) => replayBookmarksMock(...args),
  },
}));

import { OfflineWatcher } from '../component/OfflineWatcher.js';
import { apiOffline } from '../store/offline.js';

beforeEach(() => {
  replayBookmarksMock.mockReset().mockResolvedValue(undefined);
  apiOffline.value = false;
});

describe('OfflineWatcher', () => {
  it('renders nothing when online', () => {
    const { container } = render(h(OfflineWatcher));
    expect(container.innerHTML).toBe('');
  });

  it('shows offline banner when apiOffline is true', () => {
    apiOffline.value = true;
    render(h(OfflineWatcher));
    expect(screen.getByText("You're offline. Some content may be unavailable.")).toBeInTheDocument();
  });

  it('sets apiOffline and shows banner on api-offline event', () => {
    render(h(OfflineWatcher));
    expect(screen.queryByText(/offline/)).not.toBeInTheDocument();

    act(() => {
      dispatchEvent(new CustomEvent('api-offline'));
    });

    expect(apiOffline.value).toBe(true);
    expect(screen.getByText("You're offline. Some content may be unavailable.")).toBeInTheDocument();
  });

  it('clears apiOffline and dispatches retry-fetches on online event', () => {
    apiOffline.value = true;
    render(h(OfflineWatcher));

    const retryHandler = vi.fn();
    addEventListener('retry-fetches', retryHandler);

    act(() => {
      dispatchEvent(new Event('online'));
    });

    expect(apiOffline.value).toBe(false);
    expect(retryHandler).toHaveBeenCalledTimes(1);

    removeEventListener('retry-fetches', retryHandler);
  });

  it('sets apiOffline on unhandledrejection when navigator is offline', () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    render(h(OfflineWatcher));

    act(() => {
      dispatchEvent(new Event('unhandledrejection'));
    });

    expect(apiOffline.value).toBe(true);

    Object.defineProperty(navigator, 'onLine', { value: originalOnLine, configurable: true });
  });

  it('does not set apiOffline on unhandledrejection when navigator is online', () => {
    render(h(OfflineWatcher));

    act(() => {
      dispatchEvent(new Event('unhandledrejection'));
    });

    expect(apiOffline.value).toBe(false);
  });

  it('calls replayBookmarks on mount', () => {
    render(h(OfflineWatcher));
    expect(replayBookmarksMock).toHaveBeenCalledTimes(1);
  });

  it('calls replayBookmarks on online event', () => {
    render(h(OfflineWatcher));
    replayBookmarksMock.mockClear();

    act(() => {
      dispatchEvent(new Event('online'));
    });

    expect(replayBookmarksMock).toHaveBeenCalledTimes(1);
  });

  it('handles replayBookmarks rejection silently', () => {
    replayBookmarksMock.mockRejectedValue(new Error('no SW'));
    // Should not throw
    render(h(OfflineWatcher));
  });

  it('removes event listeners on unmount', () => {
    const { unmount } = render(h(OfflineWatcher));
    act(() => {
      unmount();
    });

    act(() => {
      dispatchEvent(new CustomEvent('api-offline'));
    });

    expect(apiOffline.value).toBe(false);
  });
});
