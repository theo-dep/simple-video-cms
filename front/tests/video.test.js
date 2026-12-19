import { act, render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// --- Mocks for api.js ---
const addVideoSessionMock = vi.fn();
const startVideoSessionMock = vi.fn();
const resetVideoSessionMock = vi.fn();
const clearVideoSessionMock = vi.fn();

vi.mock('../api.js', () => ({
  api: {
    addVideoSession: (...args) => addVideoSessionMock(...args),
    startVideoSession: (...args) => startVideoSessionMock(...args),
    resetVideoSession: (...args) => resetVideoSessionMock(...args),
    clearVideoSession: (...args) => clearVideoSessionMock(...args),
    videoPlaylistPath: (videoId, session) => `/api/video/${videoId}/playlist` + (session ? `?session=${session}` : ''),
  },
}));

// --- Mock for store/wb.js ---
const setVideoSessionMock = vi.fn();

vi.mock('../store/wb.js', () => ({
  swApi: {
    setVideoSession: (...args) => setVideoSessionMock(...args),
  },
  swReady: { value: true },
}));

// --- Mock for video.js ---
const videojsState = vi.hoisted(() => ({
  players: [],
  getPlayerResult: undefined,
  isSafari: false,
}));

function createMockPlayer() {
  const handlers = {};
  const techObj = {
    vhs: {
      xhr: vi.fn(),
    },
  };
  const player = {
    on: vi.fn((event, handler) => {
      handlers[event] = handler;
    }),
    src: vi.fn(),
    dispose: vi.fn(),
    ytStyle: vi.fn(),
    tech: vi.fn(() => techObj),
    _handlers: handlers,
    _tech: techObj,
  };
  return player;
}

vi.mock('video.js', () => {
  const videojsFn = vi.fn((_el, _options) => {
    const player = createMockPlayer();
    videojsState.players.push(player);
    return player;
  });
  videojsFn.getPlayer = vi.fn(() => videojsState.getPlayerResult);
  Object.defineProperty(videojsFn, 'browser', {
    get: () => ({ IS_SAFARI: videojsState.isSafari }),
  });
  return { default: videojsFn };
});

// Mock side-effect imports
vi.mock('videojs-yt-style', () => ({}));
vi.mock('videojs-mobile-ui', () => ({}));

import Video from '../component/Video.js';

describe('Video component', () => {
  beforeEach(() => {
    addVideoSessionMock.mockReset();
    startVideoSessionMock.mockReset();
    resetVideoSessionMock.mockReset();
    clearVideoSessionMock.mockReset();
    setVideoSessionMock.mockReset();
    // Default: all mocks return resolved promises
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-default' } });
    startVideoSessionMock.mockResolvedValue({ status: 200 });
    resetVideoSessionMock.mockResolvedValue({ status: 200 });
    clearVideoSessionMock.mockResolvedValue({ status: 200 });
    setVideoSessionMock.mockResolvedValue({});
    videojsState.players.length = 0;
    videojsState.getPlayerResult = undefined;
    videojsState.isSafari = false;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('renders a video element with correct attributes', () => {
    const { container } = render(h(Video, { videoId: '1' }));

    const videoEl = container.querySelector('video');
    expect(videoEl).toBeInTheDocument();
    expect(videoEl).toHaveAttribute('id', 'video-player');
    expect(videoEl).toHaveClass('video-js');
    expect(videoEl).toHaveAttribute('controls');
    expect(videoEl).toHaveAttribute('playsinline');
  });

  it('initializes videojs player on mount', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];
    expect(player.ytStyle).toHaveBeenCalled();
  });

  it('creates a session and sets the video source', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-abc' } });

    render(h(Video, { videoId: '42' }));

    await waitFor(() => {
      expect(addVideoSessionMock).toHaveBeenCalledWith('42');
    });

    await waitFor(() => {
      const player = videojsState.players[0];
      expect(player.src).toHaveBeenCalledWith({
        src: '/api/video/42/playlist?session=sess-abc',
        type: 'application/x-mpegURL',
      });
    });
  });

  it('sets source without session when session creation fails', async () => {
    addVideoSessionMock.mockRejectedValue(new Error('Network error'));

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      const player = videojsState.players[0];
      expect(player.src).toHaveBeenCalledWith({
        src: '/api/video/1/playlist',
        type: 'application/x-mpegURL',
      });
    });
  });

  it('sets source without session when session is null', async () => {
    addVideoSessionMock.mockResolvedValue({ json: null });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      const player = videojsState.players[0];
      expect(player.src).toHaveBeenCalledWith({
        src: '/api/video/1/playlist',
        type: 'application/x-mpegURL',
      });
    });
  });

  it('disposes existing player from videojs.getPlayer before creating new one', async () => {
    const existingPlayer = createMockPlayer();
    videojsState.getPlayerResult = existingPlayer;
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(existingPlayer.dispose).toHaveBeenCalled();
    });
  });

  it('disposes player on unmount', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const { unmount } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];
    act(() => {
      unmount();
    });

    expect(player.dispose).toHaveBeenCalled();
  });

  it('clears video session on unmount', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const { unmount } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(addVideoSessionMock).toHaveBeenCalled();
    });

    unmount();

    await waitFor(() => {
      expect(clearVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    });
    expect(setVideoSessionMock).toHaveBeenCalledWith('1', null);
  });

  it('starts video session on play event', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    startVideoSessionMock.mockResolvedValue({ status: 200 });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];
    // Trigger play event
    player._handlers['play']?.();

    await waitFor(() => {
      expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    });
  });

  it('notifies SW of video session via setVideoSession', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    setVideoSessionMock.mockResolvedValue({});

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(setVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    });
  });

  it('resets video session after seeking (with debounce)', async () => {
    vi.useFakeTimers();
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    resetVideoSessionMock.mockResolvedValue({ status: 200 });

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];

      // Trigger seeking event
      player._handlers['seeking']?.();

      // Advance past the 300ms debounce
      await vi.advanceTimersByTimeAsync(300);

      expect(resetVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('recovers video session on online event when no session exists', async () => {
    // First call fails (offline), so no session
    addVideoSessionMock.mockRejectedValueOnce(new Error('Offline'));
    // Second call succeeds (back online)
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-recovered' } });
    startVideoSessionMock.mockResolvedValue({ status: 200 });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      const player = videojsState.players[0];
      expect(player.src).toHaveBeenCalled();
    });

    // Simulate coming back online
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-recovered');
    });
  });

  it('reloads source on online recovery for native HLS (no vhs)', async () => {
    // First call fails (offline), so no session
    addVideoSessionMock.mockRejectedValueOnce(new Error('Offline'));
    // Second call succeeds (back online)
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-recovered' } });
    startVideoSessionMock.mockResolvedValue({ status: 200 });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      const player = videojsState.players[0];
      expect(player.src).toHaveBeenCalledTimes(1);
    });

    const player = videojsState.players[0];
    // Make tech return no vhs (native HLS)
    player.tech = vi.fn(() => ({}));

    // Simulate coming back online
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(player.src).toHaveBeenCalledTimes(2);
    });
    expect(player.src).toHaveBeenLastCalledWith({
      src: '/api/video/1/playlist?session=sess-recovered',
      type: 'application/x-mpegURL',
    });
  });

  it('patches vhs xhr on xhr-hooks-ready to add session to segment requests', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];
    const originalXhr = vi.fn();
    player._tech.vhs.xhr = originalXhr;

    // Trigger xhr-hooks-ready
    player._handlers['xhr-hooks-ready']?.();

    // Now the patched xhr should be in place
    const patchedXhr = player._tech.vhs.xhr;
    expect(patchedXhr).not.toBe(originalXhr);

    // Call the patched xhr with a segment URI
    const callback = vi.fn();
    patchedXhr({ uri: 'http://localhost/api/video/1/segment001.ts' }, callback);

    expect(originalXhr).toHaveBeenCalled();
    const calledOptions = originalXhr.mock.calls[0][0];
    expect(calledOptions.uri).toContain('session=sess-1');
  });

  it('blocks segment requests during seeking', async () => {
    vi.useFakeTimers();
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];

      // Set up xhr hooks
      const originalXhr = vi.fn();
      player._tech.vhs.xhr = originalXhr;
      player._handlers['xhr-hooks-ready']?.();

      // Start seeking
      player._handlers['seeking']?.();

      // Now call xhr with a segment — should be blocked
      const patchedXhr = player._tech.vhs.xhr;
      const callback = vi.fn();
      const result = patchedXhr({ uri: 'http://localhost/api/video/1/segment002.ts' }, callback);

      // Should return a stub object (blocked), not call originalXhr
      expect(originalXhr).not.toHaveBeenCalled();
      expect(result).toHaveProperty('abort');
      expect(result).toHaveProperty('addEventListener');

      // After seek end (debounce), the blocked request should be replayed
      await vi.advanceTimersByTimeAsync(300);
      expect(originalXhr).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets session immediately on seeking for native HLS (no vhs)', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    resetVideoSessionMock.mockResolvedValue({ status: 200 });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];
    // Make tech return no vhs (native HLS)
    player.tech = vi.fn(() => ({}));

    // Trigger seeking — should reset immediately
    player._handlers['seeking']?.();

    await waitFor(() => {
      expect(resetVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    });
  });

  it('uses Safari native HLS when IS_SAFARI is true', async () => {
    videojsState.isSafari = true;
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const videojs = (await import('video.js')).default;
    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojs).toHaveBeenCalled();
    });

    const options = videojs.mock.calls[0][1];
    expect(options.html5.vhs.overrideNative).toBe(false);
  });

  it('uses VHS override when not Safari', async () => {
    videojsState.isSafari = false;
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const videojs = (await import('video.js')).default;
    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojs).toHaveBeenCalled();
    });

    const options = videojs.mock.calls[0][1];
    expect(options.html5.vhs.overrideNative).toBe(true);
  });

  it('handles errors from startVideoSession gracefully', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    startVideoSessionMock.mockRejectedValue(new Error('Server error'));

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];
    player._handlers['play']?.();

    await waitFor(() => {
      expect(console.error).toHaveBeenCalled();
    });
  });

  it('handles errors from resetVideoSession gracefully', async () => {
    vi.useFakeTimers();
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    resetVideoSessionMock.mockRejectedValue(new Error('Server error'));

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];
      player._handlers['seeking']?.();

      await vi.advanceTimersByTimeAsync(300);

      await vi.advanceTimersByTimeAsync(0);
      expect(console.error).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles errors from clearVideoSession on unmount gracefully', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });
    clearVideoSessionMock.mockRejectedValue(new Error('Server error'));

    const { unmount } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(addVideoSessionMock).toHaveBeenCalled();
    });

    unmount();

    await waitFor(() => {
      expect(console.error).toHaveBeenCalled();
    });
  });

  it('prevents context menu on video element', () => {
    const { container } = render(h(Video, { videoId: '1' }));

    const videoEl = container.querySelector('video');
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
    videoEl.dispatchEvent(event);

    expect(preventDefaultSpy).toHaveBeenCalled();
  });

  it('disposes previous player when videoId changes (effect re-run)', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const { rerender } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const firstPlayer = videojsState.players[0];

    // Change videoId — effect re-runs, should dispose the old player
    rerender(h(Video, { videoId: '2' }));

    await waitFor(() => {
      expect(firstPlayer.dispose).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(videojsState.players.length).toBe(2);
    });
  });

  it('renews expired session on play when session is older than 50s', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-old' } });

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];

      // First play: starts session
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-old');

      // Advance time past the 50s renewal threshold
      vi.setSystemTime(60000);

      // Second play: should renew the expired session
      addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-new' } });
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      // Should have called addVideoSession again for renewal
      expect(addVideoSessionMock).toHaveBeenCalledTimes(2);
      expect(addVideoSessionMock).toHaveBeenLastCalledWith('1');
      expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-new');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not renew session on play when session is fresh (< 50s)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];

      // First play: starts session
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      expect(startVideoSessionMock).toHaveBeenCalledTimes(1);

      // Advance time by 10s (less than 50s threshold)
      vi.setSystemTime(10000);

      // Second play: should NOT renew
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      expect(addVideoSessionMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not renew session when there is no session', async () => {
    addVideoSessionMock.mockResolvedValue({ json: null });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(videojsState.players.length).toBe(1);
    });

    const player = videojsState.players[0];

    // Trigger play — should not attempt renewal since no session exists
    player._handlers['play']?.();

    await waitFor(() => {
      expect(startVideoSessionMock).not.toHaveBeenCalled();
    });
  });

  it('handles renewal when addVideoSession returns null session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    // Initial session
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-old' } });

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];

      // First play
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      // Advance past renewal threshold
      vi.setSystemTime(60000);

      // Renewal returns null session
      addVideoSessionMock.mockResolvedValueOnce({ json: null });
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      // Should not call startVideoSession with null
      const startCalls = startVideoSessionMock.mock.calls.filter((c) => c[1] === null);
      expect(startCalls).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles errors from addVideoSession during renewal gracefully', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-old' } });

    try {
      render(h(Video, { videoId: '1' }));

      await vi.advanceTimersByTimeAsync(0);
      const player = videojsState.players[0];

      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      vi.setSystemTime(60000);

      // Renewal fails
      addVideoSessionMock.mockRejectedValueOnce(new Error('Network error'));
      player._handlers['play']?.();
      await vi.advanceTimersByTimeAsync(0);

      expect(console.error).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
