import { PlayerController, UIElement, playerContext, selectFullscreen, selectPlayback } from '@videojs/html';

export function getScreenOrientation(screen = globalThis.screen, landscape = globalThis.matchMedia?.('(orientation: landscape)')?.matches ?? false) {
  const type = screen?.orientation?.type ?? '';
  if (type.startsWith('landscape')) return 'landscape';
  if (type.startsWith('portrait')) return 'portrait';
  return landscape ? 'landscape' : 'portrait';
}

export class RotationFullscreenController {
  #getFullscreen;
  #getPlayback;
  #getOrientation;
  #enterOnRotate;
  #exitOnRotate;
  #onWarning;
  #rotationRequest = false;
  #enteredByRotation = false;

  constructor({ getFullscreen, getPlayback, getOrientation, enterOnRotate, exitOnRotate, onWarning }) {
    this.#getFullscreen = getFullscreen;
    this.#getPlayback = getPlayback;
    this.#getOrientation = getOrientation;
    this.#enterOnRotate = enterOnRotate;
    this.#exitOnRotate = exitOnRotate;
    this.#onWarning = onWarning;
  }

  async orientationChange() {
    const fullscreen = this.#getFullscreen();
    const playback = this.#getPlayback();
    if (!fullscreen || !playback) return;

    if (this.#getOrientation() === 'landscape') {
      if (!this.#enterOnRotate() || fullscreen.isFullscreen || playback.paused || this.#rotationRequest) return;
      this.#rotationRequest = true;
      try {
        await fullscreen.requestFullscreen();
        if (fullscreen.isFullscreen) this.#enteredByRotation = true;
      } catch (error) {
        this.#enteredByRotation = false;
        this.#onWarning(error);
      } finally {
        this.#rotationRequest = false;
      }
      // The device may have rotated back while the request was pending: the
      // orientation event fired before the fullscreen existed. Re-run the
      // change now that it does — exits again if the device is portrait.
      if (this.#getOrientation() !== 'landscape') await this.orientationChange();
      return;
    }

    if (!this.#exitOnRotate() || !fullscreen.isFullscreen || !this.#enteredByRotation) return;
    this.#enteredByRotation = false;
    try {
      await fullscreen.exitFullscreen();
    } catch (error) {
      this.#onWarning(error);
    }
  }

  fullscreenChange() {
    const fullscreen = this.#getFullscreen();
    if (!fullscreen) return;
    if (!fullscreen.isFullscreen) {
      this.#rotationRequest = false;
      this.#enteredByRotation = false;
    } else {
      this.#enteredByRotation = this.#rotationRequest;
    }
  }
}

export class RotationFullscreenElement extends UIElement {
  static properties = {
    enterOnRotate: { type: Boolean, attribute: 'enter-on-rotate' },
    exitOnRotate: { type: Boolean, attribute: 'exit-on-rotate' },
  };

  enterOnRotate = false;
  exitOnRotate = false;
  #fullscreen = new PlayerController(this, playerContext, selectFullscreen);
  #playback = new PlayerController(this, playerContext, selectPlayback);
  #disconnect = null;
  #controller = null;

  connectedCallback() {
    super.connectedCallback();
    this.style.display = 'none';
    this.#disconnect?.abort();
    this.#disconnect = new AbortController();
    this.#controller = new RotationFullscreenController({
      getFullscreen: () => this.#fullscreen.value,
      getPlayback: () => this.#playback.value,
      getOrientation: () => getScreenOrientation(),
      enterOnRotate: () => this.enterOnRotate,
      exitOnRotate: () => this.exitOnRotate,
      onWarning: (error) => console.warn('Rotation fullscreen request failed', error),
    });

    const { signal } = this.#disconnect;
    const orientation = window.screen?.orientation;
    if (orientation) orientation.addEventListener('change', this.#onOrientationChange, { signal });
    else window.addEventListener('orientationchange', this.#onOrientationChange, { signal });
    document.addEventListener('fullscreenchange', this.#onFullscreenChange, { signal });
    document.addEventListener('webkitfullscreenchange', this.#onFullscreenChange, { signal });
  }

  disconnectedCallback() {
    this.#disconnect?.abort();
    this.#disconnect = null;
    this.#controller = null;
    super.disconnectedCallback();
  }

  #onOrientationChange = () => {
    void this.#controller?.orientationChange();
  };

  #onFullscreenChange = () => {
    this.#controller?.fullscreenChange();
  };
}

// iPhone uses native video fullscreen. A custom full-window presentation needs separate investigation.
if (!customElements.get('cms-rotation-fullscreen')) {
  customElements.define('cms-rotation-fullscreen', RotationFullscreenElement);
}
