import { readFileSync } from 'node:fs';
import { render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  addVideoSession: vi.fn(() => new Promise(() => {})),
  startVideoSession: vi.fn(),
  resetVideoSession: vi.fn(),
  clearVideoSession: vi.fn(),
}));

vi.mock('../api.js', () => ({
  api: {
    ...apiMocks,
    videoPlaylistPath: (videoId, session) => `/api/video/${videoId}/playlist${session ? `?session=${session}` : ''}`,
  },
}));

vi.mock('../store/wb.js', () => ({
  swApi: { setVideoSession: vi.fn(() => Promise.resolve()) },
}));

vi.mock('videojs-player', async () => import('../videojs/videojs-player.js'));

import Video from '../component/Video.js';

const playerStyles = readFileSync('front/assets/components/VideoPlayer.css', 'utf8');
const TAP_SETTLE_MS = 250;
const rect = { left: 0, right: 180, width: 180, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) };

// Same load-sensitive setup as long-press-rate.test.js: the store attaches in microtasks,
// so flush them instead of polling with real timers, and keep a timeout margin (the taps
// below also wait on real timers by design).
vi.setConfig({ testTimeout: 15000 });

async function settlePlayerStore(player) {
  for (let flush = 0; flush < 100 && player.store?.state?.playbackRateAvailability !== 'available'; flush++) {
    await Promise.resolve();
  }
  expect(player.store.state.playbackRateAvailability).toBe('available');
}

async function renderPlayer() {
  const view = render(h(Video, { videoId: '1' }));
  const player = view.container.querySelector('cms-video-player');
  const skin = view.container.querySelector('cms-video-neutral-skin');
  const media = view.container.querySelector('hlsjs-video');

  await settlePlayerStore(player);
  await player.updateComplete;

  const container = skin.shadowRoot.querySelector('media-container');
  container.getBoundingClientRect = () => rect;
  skin.getBoundingClientRect = () => rect;

  let paused = true;
  Object.defineProperty(media, 'paused', { get: () => paused, configurable: true });
  Object.defineProperty(media, 'play', {
    value: vi.fn(() => {
      paused = false;
      media.dispatchEvent(new Event('play'));
      return Promise.resolve();
    }),
    configurable: true,
  });
  Object.defineProperty(media, 'pause', {
    value: vi.fn(() => {
      paused = true;
      media.dispatchEvent(new Event('pause'));
      return Promise.resolve();
    }),
    configurable: true,
  });

  return { ...view, player, skin, media, container };
}

function pointer(target, type, clientX) {
  const event = new Event(type, { bubbles: true, composed: true, cancelable: true });
  Object.assign(event, {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX,
    clientY: 50,
  });
  target.dispatchEvent(event);
}

function tap(target, clientX) {
  pointer(target, 'pointerdown', clientX);
  pointer(target, 'pointerup', clientX);
}

function doubleTap(target, clientX) {
  tap(target, clientX);
  tap(target, clientX);
}

function settleTap() {
  return new Promise((resolve) => setTimeout(resolve, TAP_SETTLE_MS));
}

afterEach(() => {
  document.head.querySelectorAll('style[data-player-test]').forEach((style) => style.remove());
  vi.restoreAllMocks();
});

describe('touch playback gestures', () => {
  it('disables the iOS selection loupe and callout on the player and its media', async () => {
    const style = document.createElement('style');
    style.dataset.playerTest = 'true';
    style.textContent = playerStyles;
    document.head.append(style);
    const { player, media } = await renderPlayer();

    for (const element of [player, media]) {
      const computed = getComputedStyle(element);
      expect(computed.getPropertyValue('user-select')).toBe('none');
      expect(computed.getPropertyValue('-webkit-user-select')).toBe('none');
    }
    // jsdom does not implement these WebKit-only properties or ::part, so check their rules directly.
    // E2E checks computed values only on engines that support the property.
    expect(playerStyles).toMatch(/cms-video-player,\s*cms-video-player \*\s*\{[^}]*-webkit-touch-callout:\s*none;/);
    expect(media.shadowRoot.querySelector('video[part~="video"]')).not.toBeNull();
    expect(playerStyles).toMatch(
      /hlsjs-video::part\(video\)\s*\{[^}]*-webkit-touch-callout:\s*none;[^}]*-webkit-user-select:\s*none;[^}]*user-select:\s*none;/
    );
  });

  it('shows controls with a short tap without toggling playback', async () => {
    const { player, media } = await renderPlayer();

    await media.play();
    await waitFor(() => expect(player.store.state.paused).toBe(false));
    player.store.state.toggleControls(false);
    await waitFor(() => expect(player.store.state.controlsVisible).toBe(false));
    media.play.mockClear();

    tap(media, 90);
    await settleTap();

    expect(player.store.state.controlsVisible).toBe(true);
    expect(player.store.state.paused).toBe(false);
    expect(media.play).not.toHaveBeenCalled();
    expect(media.pause).not.toHaveBeenCalled();
  });

  it('toggles play and pause with a double tap anywhere in the native middle third', async () => {
    const { player, media } = await renderPlayer();

    // 65 and 115 are inside the middle third of the 180px test container,
    // but would be in the side regions with the old 40/20/40 split.
    doubleTap(media, 65);
    await settleTap();
    expect(media.play).toHaveBeenCalledTimes(1);
    expect(media.pause).not.toHaveBeenCalled();
    await waitFor(() => expect(player.store.state.paused).toBe(false));

    doubleTap(media, 115);
    await settleTap();
    expect(media.pause).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(player.store.state.paused).toBe(true));
  });

  it('keeps double tap seeking in the left and right regions', async () => {
    const { player, media } = await renderPlayer();
    let currentTime = 30;
    Object.defineProperty(media, 'currentTime', {
      get: () => currentTime,
      set: (value) => {
        currentTime = value;
        media.dispatchEvent(new Event('seeked'));
      },
      configurable: true,
    });
    for (const [property, value] of Object.entries({ duration: 60, readyState: 1, seeking: false })) {
      Object.defineProperty(media, property, { get: () => value, configurable: true });
    }
    media.dispatchEvent(new Event('timeupdate'));
    await waitFor(() => expect(player.store.state.currentTime).toBe(30));

    doubleTap(media, 30);
    await waitFor(() => expect(media.currentTime).toBe(20));
    await settleTap();
    doubleTap(media, 150);
    await waitFor(() => expect(media.currentTime).toBe(30));

    expect(media.play).not.toHaveBeenCalled();
    expect(media.pause).not.toHaveBeenCalled();
  });

  it('ignores taps that begin on interactive controls', async () => {
    const { skin, media } = await renderPlayer();
    const button = document.createElement('button');
    skin.append(button);

    tap(button, 90);
    await settleTap();

    expect(media.play).not.toHaveBeenCalled();
    expect(media.pause).not.toHaveBeenCalled();
  });

  it('does not toggle playback when a long press ends', async () => {
    const { media } = await renderPlayer();

    pointer(media, 'pointerdown', 150);
    await new Promise((resolve) => setTimeout(resolve, 320));
    pointer(media, 'pointerup', 150);
    await settleTap();

    expect(media.play).not.toHaveBeenCalled();
    expect(media.pause).not.toHaveBeenCalled();
  });
});
