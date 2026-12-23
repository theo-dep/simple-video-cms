import { afterEach, describe, expect, it, vi } from 'vitest';

import '../videojs/videojs-player.js';

// The store of the real player element attaches its features in microtasks after connect.
// Polling that state with real timers (waitFor) made the setup grow with machine load and
// pushed tests past the default 5 s timeout on the loaded CI runner: flush microtasks instead
// and keep a timeout margin for slow runners.
vi.setConfig({ testTimeout: 15000 });

async function settlePlayerStore(player) {
  for (let flush = 0; flush < 100 && player.store?.state?.playbackRateAvailability !== 'available'; flush++) {
    await Promise.resolve();
  }
  expect(player.store.state.playbackRateAvailability).toBe('available');
}

async function renderLongPress() {
  const player = document.createElement('cms-video-player');
  const skin = document.createElement('video-neutral-skin');
  const video = document.createElement('video');
  for (const name of ['audioTracks', 'videoTracks', 'textTracks']) {
    const tracks = new EventTarget();
    tracks.length = 0;
    tracks.item = () => null;
    tracks[Symbol.iterator] = function* () {};
    Object.defineProperty(video, name, { value: tracks, configurable: true });
  }
  const longPress = document.createElement('cms-long-press-rate');
  video.playbackRate = 1.5;
  // jsdom returns a zero rect: stub a 160px-wide boundary so the gesture side
  // is explicit — the default pointer x (100) is in the right half (forward),
  // pass clientX < 80 for the left half (rewind)
  skin.getBoundingClientRect = () => ({ left: 0, right: 160, width: 160, top: 0, bottom: 90, height: 90, x: 0, y: 0, toJSON: () => ({}) });
  skin.append(video, longPress);
  player.append(skin);
  document.body.append(player);

  await settlePlayerStore(player);
  await longPress.updateComplete;

  return { player, skin, video, longPress };
}

function pointer(target, type, init = {}) {
  const event = new Event(type, { bubbles: true, composed: true, cancelable: true });
  Object.assign(event, {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: 100,
    clientY: 100,
    ...init,
  });
  target.dispatchEvent(event);
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('cms-long-press-rate', () => {
  it('sets rate 2 after 300ms and restores the previous rate on release', async () => {
    const { player, video, longPress } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    await vi.advanceTimersByTimeAsync(299);
    expect(video.playbackRate).toBe(1.5);

    await vi.advanceTimersByTimeAsync(1);
    expect(video.playbackRate).toBe(2);
    expect(longPress).toHaveAttribute('data-active');

    pointer(video, 'pointerup');
    expect(video.playbackRate).toBe(1.5);
    expect(longPress).not.toHaveAttribute('data-active');
    player.remove();
  });

  it('rewinds while holding the left half and stops on release', async () => {
    const { player, video, longPress } = await renderLongPress();
    vi.useFakeTimers();
    video.currentTime = 30;

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(299);
    expect(video.currentTime).toBe(30);

    await vi.advanceTimersByTimeAsync(1);
    expect(video.currentTime).toBeLessThan(30);
    expect(video.playbackRate).toBe(1.5);
    expect(longPress).toHaveAttribute('data-active');

    const afterStart = video.currentTime;
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.currentTime).toBeLessThan(afterStart);
    expect(video.playbackRate).toBe(1.5);

    pointer(video, 'pointerup', { clientX: 40 });
    expect(longPress).not.toHaveAttribute('data-active');
    const atRelease = video.currentTime;
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.currentTime).toBe(atRelease);
    player.remove();
  });

  it('paces MSE rewind from presented frames without waiting for the fallback timer', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'hlsjs';
    let time = 30;
    Object.defineProperty(video, 'currentTime', {
      get: () => time,
      set: (value) => {
        time = value;
      },
      configurable: true,
    });
    const callbacks = [];
    video.requestVideoFrameCallback = vi.fn((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    video.cancelVideoFrameCallback = vi.fn();

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    expect(time).toBeCloseTo(29.9, 5);
    expect(callbacks).toHaveLength(1);

    // No timer-driven seek is allowed while the frame is pending. The next
    // seek happens directly in the frame callback, not at the next 50 ms tick.
    await vi.advanceTimersByTimeAsync(50);
    expect(time).toBeCloseTo(29.9, 5);
    callbacks[0]();
    expect(time).toBeCloseTo(29.8, 5);
    expect(callbacks).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1000);
    expect(time).toBeCloseTo(29.8, 5);

    await vi.advanceTimersByTimeAsync(50);
    callbacks[1]();
    // The target is 2× the elapsed hold time, not 0.1 s per presented frame.
    expect(time).toBeCloseTo(27.7, 5);
    expect(callbacks).toHaveLength(3);

    pointer(video, 'pointerup', { clientX: 40 });
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledWith(3);
    const atRelease = time;
    await vi.advanceTimersByTimeAsync(1000);
    expect(time).toBe(atRelease);
    player.remove();
  });

  it('keeps the x2 target when playback advances between MSE frames', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'hlsjs';
    let time = 30;
    Object.defineProperty(video, 'currentTime', {
      get: () => time,
      set: (value) => {
        time = value;
      },
      configurable: true,
    });
    const callbacks = [];
    video.requestVideoFrameCallback = vi.fn((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    video.cancelVideoFrameCallback = vi.fn();

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    expect(time).toBeCloseTo(29.9, 5);

    time += 0.05; // natural playback during the next 50 ms
    await vi.advanceTimersByTimeAsync(50);
    callbacks[0]();

    expect(time).toBeCloseTo(29.8, 5);
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('ignores a cancelled frame callback from an earlier hold', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'hlsjs';
    let time = 30;
    Object.defineProperty(video, 'currentTime', {
      get: () => time,
      set: (value) => {
        time = value;
      },
      configurable: true,
    });
    const callbacks = [];
    video.requestVideoFrameCallback = vi.fn((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    video.cancelVideoFrameCallback = vi.fn();

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    pointer(video, 'pointerup', { clientX: 40 });
    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    expect(callbacks).toHaveLength(2);
    const beforeStaleCallback = time;

    callbacks[0]();
    await vi.advanceTimersByTimeAsync(1000);
    expect(time).toBe(beforeStaleCallback);

    callbacks[1]();
    await vi.advanceTimersByTimeAsync(50);
    expect(time).toBeLessThan(beforeStaleCallback);
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('keeps timer-paced rewind on native HLS', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'browser';
    video.currentTime = 30;
    video.requestVideoFrameCallback = vi.fn();

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(1300);

    expect(video.currentTime).toBeLessThan(29);
    expect(video.requestVideoFrameCallback).not.toHaveBeenCalled();
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('falls back to timer-paced rewind when MSE has no frame callback API', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'hlsjs';
    video.currentTime = 30;
    video.requestVideoFrameCallback = undefined;

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(1300);

    expect(video.currentTime).toBeLessThan(29);
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('rewinds in small frequent steps rather than big jumps', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    const positions = [];
    let time = 30;
    Object.defineProperty(video, 'currentTime', {
      get: () => time,
      set: (value) => {
        positions.push(value);
        time = value;
      },
      configurable: true,
    });

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    await vi.advanceTimersByTimeAsync(500);

    // ×2 speed is kept (~1 s rewound per 500 ms of hold, plus the immediate
    // first step) but split into small steps: big infrequent jumps look choppy
    expect(positions.length).toBeGreaterThan(5);
    for (let index = 1; index < positions.length; index++) {
      expect(positions[index - 1] - positions[index]).toBeLessThanOrEqual(0.11);
    }
    expect(time).toBeCloseTo(28.9, 5);
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('does not rewind when holding the right half', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.currentTime = 30;

    pointer(video, 'pointerdown', { clientX: 100 });
    await vi.advanceTimersByTimeAsync(300);
    expect(video.playbackRate).toBe(2);

    await vi.advanceTimersByTimeAsync(1000);
    expect(video.currentTime).toBe(30);
    pointer(video, 'pointerup', { clientX: 100 });
    player.remove();
  });

  it('clamps the rewind at the start of the video', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.currentTime = 0.2;

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(2000);

    expect(video.currentTime).toBe(0);
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('keeps frame-paced MSE rewind clamped at zero when playback advances', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'hlsjs';
    let time = 0;
    Object.defineProperty(video, 'currentTime', {
      get: () => time,
      set: (value) => {
        time = value;
      },
      configurable: true,
    });
    const callbacks = [];
    video.requestVideoFrameCallback = vi.fn((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    video.cancelVideoFrameCallback = vi.fn();

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    expect(time).toBe(0);

    time = 0.2; // natural playback after the clamp was reached
    await vi.advanceTimersByTimeAsync(50);
    expect(time).toBe(0);
    expect(callbacks).toHaveLength(1);
    pointer(video, 'pointerup', { clientX: 40 });
    player.remove();
  });

  it('clamps frame-paced MSE rewind at zero without waiting for another frame', async () => {
    const { player, video, longPress } = await renderLongPress();
    vi.useFakeTimers();
    video.engineName = 'hlsjs';
    video.currentTime = 0.05;
    const callbacks = [];
    video.requestVideoFrameCallback = vi.fn((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    video.cancelVideoFrameCallback = vi.fn();

    pointer(video, 'pointerdown', { clientX: 40 });
    await vi.advanceTimersByTimeAsync(300);
    expect(video.currentTime).toBe(0);
    expect(callbacks).toHaveLength(1);

    callbacks[0]();
    await vi.advanceTimersByTimeAsync(1000);
    expect(video.currentTime).toBe(0);
    expect(callbacks).toHaveLength(1);
    expect(longPress).toHaveAttribute('data-active');
    pointer(video, 'pointerup', { clientX: 40 });
    expect(video.cancelVideoFrameCallback).not.toHaveBeenCalled();
    player.remove();
  });

  it('leaves short taps to the native gesture recognizer', async () => {
    const { player, video, longPress } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    pointer(video, 'pointerup');
    await vi.advanceTimersByTimeAsync(300);

    expect(video.playbackRate).toBe(1.5);
    expect(longPress).not.toHaveAttribute('data-active');
    player.remove();
  });

  it('cancels the long press after 10px of movement', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    pointer(video, 'pointermove', { clientX: 111 });
    await vi.advanceTimersByTimeAsync(300);

    expect(video.playbackRate).toBe(1.5);
    pointer(video, 'pointerup');
    player.remove();
  });

  it('keeps the gesture active within the movement threshold and ignores other pointer ids', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    pointer(video, 'pointermove', { clientX: 105, clientY: 105, pointerId: 2 });
    pointer(video, 'pointermove', { clientX: 105, clientY: 105 });
    await vi.advanceTimersByTimeAsync(300);

    expect(video.playbackRate).toBe(2);
    pointer(video, 'pointerup');
    expect(video.playbackRate).toBe(1.5);
    player.remove();
  });

  it('restores the previous rate when the window loses focus', async () => {
    const { player, video } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    await vi.advanceTimersByTimeAsync(300);
    window.dispatchEvent(new Event('blur'));

    expect(video.playbackRate).toBe(1.5);
    player.remove();
  });

  it('ignores gestures started on interactive controls and mouse input', async () => {
    const { player, skin, video } = await renderLongPress();
    const button = document.createElement('button');
    skin.append(button);
    vi.useFakeTimers();

    pointer(button, 'pointerdown');
    pointer(video, 'pointerdown', { pointerType: 'mouse' });
    await vi.advanceTimersByTimeAsync(300);

    expect(video.playbackRate).toBe(1.5);
    player.remove();
  });

  it('restores the previous rate on pointercancel and when disconnected', async () => {
    const { player, video, longPress } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    await vi.advanceTimersByTimeAsync(300);
    pointer(video, 'pointercancel');
    expect(video.playbackRate).toBe(1.5);

    pointer(video, 'pointerdown');
    await vi.advanceTimersByTimeAsync(300);
    expect(video.playbackRate).toBe(2);
    expect(longPress).toHaveAttribute('data-active');

    player.remove();
    expect(video.playbackRate).toBe(1.5);
    expect(longPress).not.toHaveAttribute('data-active');
  });

  it('falls back to the media element when the player store is destroyed mid-press', async () => {
    const { player, video, longPress } = await renderLongPress();
    vi.useFakeTimers();

    pointer(video, 'pointerdown');
    // the target dies during the 300 ms delay, while the element stays connected
    player.store.destroy();
    await vi.advanceTimersByTimeAsync(300);

    expect(video.playbackRate).toBe(2);
    expect(longPress).toHaveAttribute('data-active');
    player.remove();
  });
});
