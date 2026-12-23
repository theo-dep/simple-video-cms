import { afterEach, describe, expect, it, vi } from 'vitest';

import { RotationFullscreenController, RotationFullscreenElement, getScreenOrientation } from '../videojs/rotation-fullscreen.js';

const originalScreenOrientation = window.screen.orientation;
const originalMatchMedia = globalThis.matchMedia;

afterEach(() => {
  document.body.replaceChildren();
  Object.defineProperty(window.screen, 'orientation', { value: originalScreenOrientation, configurable: true });
  globalThis.matchMedia = originalMatchMedia;
});

function setup({ paused = false, isFullscreen = false, orientation = 'landscape', enter = true, exit = true } = {}) {
  const fullscreen = {
    isFullscreen,
    requestFullscreen: vi.fn(async () => {}),
    exitFullscreen: vi.fn(async () => {}),
  };
  const playback = { paused };
  const onWarning = vi.fn();
  const controller = new RotationFullscreenController({
    getFullscreen: () => fullscreen,
    getPlayback: () => playback,
    getOrientation: () => orientation,
    enterOnRotate: () => enter,
    exitOnRotate: () => exit,
    onWarning,
  });
  return { controller, fullscreen, playback, onWarning, setOrientation: (value) => (orientation = value) };
}

describe('RotationFullscreenController', () => {
  it('enters fullscreen on landscape while playing and exits on portrait only for that request', async () => {
    const { controller, fullscreen, setOrientation } = setup();

    const request = controller.orientationChange();
    fullscreen.isFullscreen = true;
    controller.fullscreenChange();
    await request;
    expect(fullscreen.requestFullscreen).toHaveBeenCalledTimes(1);

    setOrientation('portrait');
    await controller.orientationChange();
    expect(fullscreen.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('does not enter fullscreen while paused or when already fullscreen', async () => {
    const paused = setup({ paused: true });
    await paused.controller.orientationChange();
    expect(paused.fullscreen.requestFullscreen).not.toHaveBeenCalled();

    const fullscreen = setup({ isFullscreen: true });
    await fullscreen.controller.orientationChange();
    expect(fullscreen.fullscreen.requestFullscreen).not.toHaveBeenCalled();
  });

  it('handles a rejected request without an unhandled rejection or a later exit', async () => {
    const { controller, fullscreen, onWarning, setOrientation } = setup();
    fullscreen.requestFullscreen.mockRejectedValue(new Error('No user activation'));

    await controller.orientationChange();
    expect(onWarning).toHaveBeenCalled();

    setOrientation('portrait');
    await controller.orientationChange();
    expect(fullscreen.exitFullscreen).not.toHaveBeenCalled();
  });

  it('exits when the device rotates back to portrait while the request is pending', async () => {
    const { controller, fullscreen, setOrientation } = setup();
    fullscreen.requestFullscreen.mockImplementation(async () => {
      // the user rotates back before the request resolves: the orientation
      // event fired while the fullscreen did not exist yet
      setOrientation('portrait');
      fullscreen.isFullscreen = true;
      controller.fullscreenChange();
    });

    await controller.orientationChange();

    expect(fullscreen.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(fullscreen.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('captures an exit rejection', async () => {
    const { controller, fullscreen, onWarning, setOrientation } = setup();
    const request = controller.orientationChange();
    fullscreen.isFullscreen = true;
    controller.fullscreenChange();
    await request;
    fullscreen.exitFullscreen.mockRejectedValue(new Error('Exit rejected'));

    setOrientation('portrait');
    await controller.orientationChange();

    expect(onWarning).toHaveBeenCalled();
  });

  it('does not exit a manually entered fullscreen on portrait', async () => {
    const { controller, fullscreen, setOrientation } = setup({ isFullscreen: true });
    controller.fullscreenChange();

    setOrientation('portrait');
    await controller.orientationChange();

    expect(fullscreen.exitFullscreen).not.toHaveBeenCalled();
  });

  it('clears rotation ownership when fullscreen exits', async () => {
    const { controller, fullscreen, setOrientation } = setup();
    const request = controller.orientationChange();
    fullscreen.isFullscreen = true;
    controller.fullscreenChange();
    await request;

    fullscreen.isFullscreen = false;
    controller.fullscreenChange();
    fullscreen.isFullscreen = true;
    controller.fullscreenChange();
    setOrientation('portrait');
    await controller.orientationChange();

    expect(fullscreen.exitFullscreen).not.toHaveBeenCalled();
  });

  it('does nothing before player features are attached', async () => {
    const controller = new RotationFullscreenController({
      getFullscreen: () => undefined,
      getPlayback: () => undefined,
      getOrientation: () => 'landscape',
      enterOnRotate: () => true,
      exitOnRotate: () => true,
      onWarning: vi.fn(),
    });

    await controller.orientationChange();
    expect(() => controller.fullscreenChange()).not.toThrow();
  });

  it('respects disabled enter and exit options', async () => {
    const { controller, fullscreen, setOrientation } = setup({ enter: false, exit: false });
    await controller.orientationChange();
    expect(fullscreen.requestFullscreen).not.toHaveBeenCalled();

    fullscreen.isFullscreen = true;
    controller.fullscreenChange();
    setOrientation('portrait');
    await controller.orientationChange();
    expect(fullscreen.exitFullscreen).not.toHaveBeenCalled();
  });
});

describe('cms-rotation-fullscreen', () => {
  it('registers the element and reads its opt-in attributes', async () => {
    const element = document.createElement('cms-rotation-fullscreen');
    element.setAttribute('enter-on-rotate', '');
    element.setAttribute('exit-on-rotate', '');
    document.body.append(element);
    await element.updateComplete;

    expect(element).toBeInstanceOf(RotationFullscreenElement);
    expect(element.enterOnRotate).toBe(true);
    expect(element.exitOnRotate).toBe(true);

    window.dispatchEvent(new Event('orientationchange'));
    document.dispatchEvent(new Event('fullscreenchange'));
    await Promise.resolve();
    element.remove();
    document.dispatchEvent(new Event('fullscreenchange'));
  });

  it('listens to the Screen Orientation API when available', async () => {
    const orientation = new EventTarget();
    orientation.type = 'landscape-primary';
    Object.defineProperty(window.screen, 'orientation', { value: orientation, configurable: true });
    const element = document.createElement('cms-rotation-fullscreen');
    document.body.append(element);
    await element.updateComplete;

    orientation.dispatchEvent(new Event('change'));
    await Promise.resolve();
    element.remove();
  });
});

describe('getScreenOrientation', () => {
  it('uses the Screen Orientation type when available', () => {
    expect(getScreenOrientation({ orientation: { type: 'landscape-secondary' } })).toBe('landscape');
    expect(getScreenOrientation({ orientation: { type: 'portrait-primary' } })).toBe('portrait');
  });

  it('accepts an explicit media query result as fallback', () => {
    expect(getScreenOrientation({}, true)).toBe('landscape');
    expect(getScreenOrientation({}, false)).toBe('portrait');
  });

  it('uses matchMedia by default when the Screen Orientation type is unavailable', () => {
    globalThis.matchMedia = vi.fn(() => ({ matches: true }));

    expect(getScreenOrientation({})).toBe('landscape');
    expect(globalThis.matchMedia).toHaveBeenCalledWith('(orientation: landscape)');
  });
});
