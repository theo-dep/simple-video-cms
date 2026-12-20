import { render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

// --- Mock for the Video.js 10 player bundle (built by rollup, see front/rollup*.config.js) ---
const playerMocks = vi.hoisted(() => ({
  createHlsSessionLoader: vi.fn(() => class MockSessionLoader {}),
}));

vi.mock('videojs-player', () => ({
  createHlsSessionLoader: (...args) => playerMocks.createHlsSessionLoader(...args),
}));

// The bundle registers the custom elements: stub them for jsdom
for (const name of ['video-player', 'video-neutral-skin', 'hlsjs-video']) {
  if (!customElements.get(name)) {
    customElements.define(name, class extends HTMLElement {});
  }
}

import Video from '../component/Video.js';

const originalCanPlayType = HTMLMediaElement.prototype.canPlayType;

function setNativeHlsSupported(supported) {
  HTMLMediaElement.prototype.canPlayType = vi.fn((type) => (supported && type === 'application/vnd.apple.mpegurl' ? 'maybe' : ''));
}

function getMedia(container) {
  return container.querySelector('hlsjs-video');
}

describe('Video component', () => {
  beforeEach(() => {
    addVideoSessionMock.mockReset();
    startVideoSessionMock.mockReset();
    resetVideoSessionMock.mockReset();
    clearVideoSessionMock.mockReset();
    setVideoSessionMock.mockReset();
    playerMocks.createHlsSessionLoader.mockClear();
    // Default: all mocks return resolved promises
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-default' } });
    startVideoSessionMock.mockResolvedValue({ status: 200 });
    resetVideoSessionMock.mockResolvedValue({ status: 200 });
    clearVideoSessionMock.mockResolvedValue({ status: 200 });
    setVideoSessionMock.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    HTMLMediaElement.prototype.canPlayType = originalCanPlayType;
    vi.useRealTimers();
  });

  it('renders the Video.js 10 player markup', () => {
    const { container } = render(h(Video, { videoId: '1' }));

    const player = container.querySelector('video-player');
    expect(player).toBeInTheDocument();
    expect(player).toHaveAttribute('default-playback-rates', '0.25 0.5 0.75 1 1.5 2');

    const skin = container.querySelector('video-neutral-skin');
    expect(skin).toBeInTheDocument();
    // the skin is the visible player surface: display:contents elements like
    // video-player and hlsjs-video have no box of their own
    expect(skin).toHaveAttribute('id', 'video-player');

    const media = getMedia(container);
    expect(media).toBeInTheDocument();
    expect(media).toHaveAttribute('playsinline');
    expect(media).toHaveAttribute('preload', 'metadata');
    // the skin provides the controls
    expect(media).not.toHaveAttribute('controls');
  });

  it('disables remote playback on the media, which hides the skin cast and AirPlay buttons', () => {
    const { container } = render(h(Video, { videoId: '1' }));

    expect(getMedia(container)).toHaveAttribute('disableremoteplayback');
  });

  it('blocks the contextmenu event on the whole player in the capture phase', () => {
    const { container } = render(h(Video, { videoId: '1' }));

    const media = getMedia(container);
    let reachedDocument = false;
    const onDocumentContextMenu = () => {
      reachedDocument = true;
    };
    document.addEventListener('contextmenu', onDocumentContextMenu);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    media.dispatchEvent(event);
    document.removeEventListener('contextmenu', onDocumentContextMenu);

    expect(event.defaultPrevented).toBe(true);
    // stopped at the player element: neither the browser menu nor the skin
    // context menu (shadow DOM) ever sees the event
    expect(reachedDocument).toBe(false);
  });

  it('creates a session and sets the hls source', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-abc' } });

    const { container } = render(h(Video, { videoId: '42' }));

    await waitFor(() => {
      expect(addVideoSessionMock).toHaveBeenCalledWith('42');
    });

    await waitFor(() => {
      const media = getMedia(container);
      expect(media.source).toMatchObject({
        src: '/api/video/42/playlist?session=sess-abc',
        type: 'application/vnd.apple.mpegurl',
        preferPlayback: 'mse',
      });
    });

    const media = getMedia(container);
    // the hls.js fragment loader class built for this player state
    expect(media.source.engine.hlsJs.fLoader).toBe(playerMocks.createHlsSessionLoader.mock.results[0].value);
    // the loader state is shared: it sees the current session
    expect(playerMocks.createHlsSessionLoader.mock.calls[0][0].session).toBe('sess-abc');
  });

  it('prefers native HLS when canPlayType supports it (Safari)', async () => {
    setNativeHlsSupported(true);

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source?.preferPlayback).toBe('native');
    });
  });

  it('sets source without session when session creation fails', async () => {
    addVideoSessionMock.mockRejectedValue(new Error('Network error'));

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source?.src).toBe('/api/video/1/playlist');
    });
  });

  it('sets source without session when session is null', async () => {
    addVideoSessionMock.mockResolvedValue({ json: null });

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source?.src).toBe('/api/video/1/playlist');
    });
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

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source).toBeDefined();
    });

    getMedia(container).dispatchEvent(new Event('play'));

    await waitFor(() => {
      expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    });
  });

  it('notifies SW of video session via setVideoSession', async () => {
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(setVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
    });
  });

  it('resets video session after seeking (with debounce)', async () => {
    vi.useFakeTimers();
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const { container } = render(h(Video, { videoId: '1' }));

    await vi.advanceTimersByTimeAsync(0);
    const media = getMedia(container);
    expect(media.source).toBeDefined();

    media.dispatchEvent(new Event('seeking'));
    expect(resetVideoSessionMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);

    expect(resetVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
  });

  it('resets video session right away when seeking on native HLS', async () => {
    vi.useFakeTimers();
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const { container } = render(h(Video, { videoId: '1' }));

    await vi.advanceTimersByTimeAsync(0);
    const media = getMedia(container);
    expect(media.source).toBeDefined();
    media.engineName = 'browser';

    media.dispatchEvent(new Event('seeking'));

    expect(resetVideoSessionMock).toHaveBeenCalledWith('1', 'sess-1');
  });

  it('renews the session on play after 50s', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-old' } });

    const { container } = render(h(Video, { videoId: '1' }));

    await vi.advanceTimersByTimeAsync(0);
    const media = getMedia(container);

    // First play: starts the session
    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);
    expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-old');

    // Advance time past the 50s renewal threshold
    vi.setSystemTime(60000);

    // Second play: should renew the expired session
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-new' } });
    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);

    expect(addVideoSessionMock).toHaveBeenCalledTimes(2);
    expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-new');
    // the loader state carries the renewed session
    expect(playerMocks.createHlsSessionLoader.mock.calls[0][0].session).toBe('sess-new');
  });

  it('does not renew session on play when session is fresh (< 50s)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-1' } });

    const { container } = render(h(Video, { videoId: '1' }));

    await vi.advanceTimersByTimeAsync(0);
    const media = getMedia(container);

    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);
    expect(startVideoSessionMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(10000);

    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);

    expect(addVideoSessionMock).toHaveBeenCalledTimes(1);
  });

  it('does not renew session when there is no session', async () => {
    addVideoSessionMock.mockResolvedValue({ json: null });

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source).toBeDefined();
    });

    getMedia(container).dispatchEvent(new Event('play'));

    await waitFor(() => {
      expect(startVideoSessionMock).not.toHaveBeenCalled();
    });
  });

  it('handles renewal when addVideoSession returns null session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-old' } });

    const { container } = render(h(Video, { videoId: '1' }));

    await vi.advanceTimersByTimeAsync(0);
    const media = getMedia(container);

    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);

    vi.setSystemTime(60000);

    addVideoSessionMock.mockResolvedValueOnce({ json: null });
    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);

    const startCalls = startVideoSessionMock.mock.calls.filter((c) => c[1] === null);
    expect(startCalls).toHaveLength(0);
  });

  it('handles errors from addVideoSession during renewal gracefully', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    addVideoSessionMock.mockResolvedValueOnce({ json: { session: 'sess-old' } });

    const { container } = render(h(Video, { videoId: '1' }));

    await vi.advanceTimersByTimeAsync(0);
    const media = getMedia(container);

    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);

    vi.setSystemTime(60000);

    addVideoSessionMock.mockRejectedValueOnce(new Error('Network error'));
    media.dispatchEvent(new Event('play'));
    await vi.advanceTimersByTimeAsync(0);

    expect(console.error).toHaveBeenCalled();
  });

  it('creates and starts a session when back online, without reloading the source on MSE', async () => {
    addVideoSessionMock.mockResolvedValueOnce({ json: null });

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source?.src).toBe('/api/video/1/playlist');
    });

    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-new' } });
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-new');
    });
    // the loader attaches the session to segment requests: no source reload
    expect(getMedia(container).src).toBeUndefined();
  });

  it('reloads the playlist when back online on native HLS', async () => {
    addVideoSessionMock.mockResolvedValueOnce({ json: null });

    const { container } = render(h(Video, { videoId: '1' }));

    await waitFor(() => {
      expect(getMedia(container).source?.src).toBe('/api/video/1/playlist');
    });

    const media = getMedia(container);
    media.engineName = 'browser';

    addVideoSessionMock.mockResolvedValue({ json: { session: 'sess-new' } });
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(media.src).toBe('/api/video/1/playlist?session=sess-new');
    });
    expect(startVideoSessionMock).toHaveBeenCalledWith('1', 'sess-new');
  });
});
