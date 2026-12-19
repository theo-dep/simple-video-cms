import { act, fireEvent, render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const addVideoToOfflineCacheMock = vi.fn();
const removeVideoFromOfflineCacheMock = vi.fn();
const isVideoCachedMock = vi.fn();

vi.mock('../store/cache.js', () => ({
  cache: {
    videos: { value: [], subscribe: vi.fn(() => vi.fn()) },
    autoVideos: { value: [] },
    storageInfo: { value: null },
  },
  addVideoToOfflineCache: (...args) => addVideoToOfflineCacheMock(...args),
  removeVideoFromOfflineCache: (...args) => removeVideoFromOfflineCacheMock(...args),
  isVideoCached: (...args) => isVideoCachedMock(...args),
}));

const swReadyState = vi.hoisted(() => ({ value: false }));

vi.mock('../store/wb.js', () => ({
  swReady: swReadyState,
  swApi: {
    setVideoSession: vi.fn(),
  },
}));

import { CacheVideoButton } from '../component/CacheVideoButton.js';
import { cache } from '../store/cache.js';

describe('CacheVideoButton', () => {
  beforeEach(() => {
    addVideoToOfflineCacheMock.mockReset();
    removeVideoFromOfflineCacheMock.mockReset();
    isVideoCachedMock.mockReset();
    isVideoCachedMock.mockReturnValue(false);
    swReadyState.value = true;
    cache.videos.value = [];
    cache.videos.subscribe = vi.fn(() => vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('renders inactive state when video is not cached', () => {
    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    expect(btn).not.toHaveClass('is-active');
    expect(btn).toHaveAttribute('title', 'Add to downloads');
  });

  it('renders active state when video is cached', () => {
    isVideoCachedMock.mockReturnValue(true);

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    expect(btn).toHaveClass('is-active');
    expect(btn).toHaveAttribute('title', 'Remove from downloads');
  });

  it('adds video to offline cache on click when not cached', async () => {
    addVideoToOfflineCacheMock.mockResolvedValue(undefined);
    isVideoCachedMock.mockReturnValue(false);

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    fireEvent.click(container.querySelector('.toggle-button'));

    await waitFor(() => {
      expect(addVideoToOfflineCacheMock).toHaveBeenCalledWith(1, 'My Video');
    });
  });

  it('removes video from offline cache on click when cached', async () => {
    isVideoCachedMock.mockReturnValue(true);
    removeVideoFromOfflineCacheMock.mockResolvedValue(undefined);

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    fireEvent.click(container.querySelector('.toggle-button'));

    await waitFor(() => {
      expect(removeVideoFromOfflineCacheMock).toHaveBeenCalledWith(1);
    });
  });

  it('shows error and reverts state when add fails', async () => {
    addVideoToOfflineCacheMock.mockRejectedValue(new Error('Quota exceeded'));
    isVideoCachedMock.mockReturnValue(false);

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    await waitFor(() => {
      expect(btn).toHaveClass('has-error');
    });
    expect(btn).toHaveAttribute('title', 'Quota exceeded');
  });

  it('shows error and reverts state when remove fails', async () => {
    isVideoCachedMock.mockReturnValue(true);
    removeVideoFromOfflineCacheMock.mockRejectedValue(new Error('SW unreachable'));

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    await waitFor(() => {
      expect(btn).toHaveClass('has-error');
    });
    expect(btn).toHaveAttribute('title', 'SW unreachable');
  });

  it('shows loading state while operation is in progress', async () => {
    let resolveAdd;
    addVideoToOfflineCacheMock.mockReturnValue(
      new Promise((resolve) => {
        resolveAdd = resolve;
      })
    );
    isVideoCachedMock.mockReturnValue(false);

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    expect(btn).toHaveClass('is-loading');

    resolveAdd(undefined);
    await waitFor(() => {
      expect(btn).not.toHaveClass('is-loading');
    });
  });

  it('applies custom className', () => {
    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    expect(container.querySelector('.toggle-button')).toHaveClass('cache-video-button');
  });

  it('passes location attribute to ToggleIconButton', () => {
    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'video' }));

    expect(container.querySelector('.toggle-button')).toHaveAttribute('location', 'video');
  });

  it('does not check cached state when swReady is false', () => {
    swReadyState.value = false;
    isVideoCachedMock.mockReturnValue(true); // would return true, but should not be called

    const { container } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    expect(btn).not.toHaveClass('is-active');
    expect(isVideoCachedMock).not.toHaveBeenCalled();
  });

  it('subscribes to cache.videos changes', () => {
    render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));

    expect(cache.videos.subscribe).toHaveBeenCalled();
  });

  it('unsubscribes on unmount', () => {
    const unsubscribeMock = vi.fn();
    cache.videos.subscribe = vi.fn(() => unsubscribeMock);

    const { unmount } = render(h(CacheVideoButton, { id: 1, title: 'My Video', location: 'home' }));
    act(() => {
      unmount();
    });

    expect(unsubscribeMock).toHaveBeenCalled();
  });
});
