import { PlayerController, UIElement, playerContext, selectPlaybackRate } from '@videojs/html';

const LONG_PRESS_DELAY = 300;
const MOVE_THRESHOLD = 10;
const ACTIVE_RATE = 2;
// The left half rewinds instead of speeding up: a negative playbackRate is not
// reliably supported by HTML media elements (Chrome and Firefox ignore it), so
// rewinding runs as repeated backward seeks. Fallback steps of 0.1 s every
// 50 ms target a ×2 rewind. On MSE, the target is 2× the elapsed hold time and
// each presented frame schedules the next seek directly, so slow frames are
// caught up by the wall-clock target and no timer adds latency between frames.
// Native HLS and browsers without requestVideoFrameCallback keep the timer pace
// (on native HLS a hold costs two session resets: start and end).
const REWIND_TICK_MS = 50;
const REWIND_STEP_S = 0.1;
// Error codes from @videojs/html PlayerController when the target is unavailable
const ERROR_NO_TARGET = 'NO_TARGET';
const ERROR_DESTROYED = 'DESTROYED';
const INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'select',
  'textarea',
  'a[href]',
  '[role="button"]',
  '[role="menu"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="slider"]',
  '[data-interactive]',
].join(',');

function isInteractiveTarget(event, boundary) {
  for (const node of event.composedPath()) {
    if (node === boundary) return false;
    if (node instanceof Element && node.matches(INTERACTIVE_SELECTOR)) return true;
  }
  return false;
}

export class LongPressRateElement extends UIElement {
  #player = new PlayerController(this, playerContext);
  #playbackRate = new PlayerController(this, playerContext, selectPlaybackRate);
  #disconnect = null;
  #timer = null;
  #pointerId = null;
  #startX = 0;
  #startY = 0;
  #previousRate = 1;
  #rateState = null;
  #media = null;
  #active = false;
  #direction = 'forward';
  #rewindTimer = null;
  #frameWait = null;
  #rewindOrigin = null;

  connectedCallback() {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
    this.textContent = `×${ACTIVE_RATE}`;
    this.#disconnect?.abort();
    this.#disconnect = new AbortController();

    const boundary = this.parentElement;
    if (!boundary) return;
    const { signal } = this.#disconnect;
    boundary.addEventListener('pointerdown', this.#onPointerDown, { signal });
    boundary.addEventListener('pointermove', this.#onPointerMove, { signal });
    boundary.addEventListener('pointerup', this.#onPointerUp, { signal });
    boundary.addEventListener('pointercancel', this.#onPointerCancel, { signal });
    window.addEventListener('blur', this.#onWindowBlur, { signal });
  }

  disconnectedCallback() {
    this.#cancelLongPress();
    this.#resetPointer();
    this.#disconnect?.abort();
    this.#disconnect = null;
    super.disconnectedCallback();
  }

  #onPointerDown = (event) => {
    if (this.#pointerId !== null || !event.isPrimary || event.pointerType === 'mouse' || event.button !== 0) return;
    const boundary = this.parentElement;
    if (!boundary || isInteractiveTarget(event, boundary)) return;
    const rateState = this.#playbackRate.value;
    if (rateState?.playbackRateAvailability !== 'available') return;

    this.#pointerId = event.pointerId;
    this.#startX = event.clientX;
    this.#startY = event.clientY;
    const rect = boundary.getBoundingClientRect();
    this.#direction = event.clientX - rect.left < rect.width / 2 ? 'backward' : 'forward';
    this.#previousRate = rateState.playbackRate;
    this.#rateState = rateState;
    this.#media = this.#player.value?.target.media ?? null;
    this.#timer = setTimeout(this.#startLongPress, LONG_PRESS_DELAY);
  };

  #startLongPress = () => {
    this.#timer = null;
    if (this.#pointerId === null || !this.#rateState) return;
    this.#active = true;
    if (this.#direction === 'backward') {
      this.textContent = `« ×${ACTIVE_RATE}`;
      this.#rewindOrigin = null;
      this.#rewindTick();
      if (!this.#getFrameMedia(this.#media)) {
        this.#rewindTimer = setInterval(this.#rewindTick, REWIND_TICK_MS);
      }
    } else {
      try {
        this.#rateState.setPlaybackRate(ACTIVE_RATE);
      } catch (error) {
        // The player target can die between the pointerdown and this timer:
        // same guards as #cancelLongPress, fall back to the media element
        if (error?.code !== ERROR_NO_TARGET && error?.code !== ERROR_DESTROYED) throw error;
        if (this.#media) this.#media.playbackRate = ACTIVE_RATE;
      }
    }
    this.toggleAttribute('data-active', true);
  };

  #rewindTick = () => {
    const media = this.#media;
    if (!media || this.#frameWait) return;
    const currentTime = media.currentTime;
    const frameMedia = this.#getFrameMedia(media);
    let target = Math.max(0, currentTime - REWIND_STEP_S);

    if (frameMedia) {
      const now = performance.now();
      if (!this.#rewindOrigin) {
        // The immediate first step covers one tick, then the origin tracks the
        // whole hold so slow frames are caught up at the same ×2 wall-clock rate.
        this.#rewindOrigin = { at: now - (REWIND_STEP_S / ACTIVE_RATE) * 1000, time: currentTime };
      }
      const elapsed = (now - this.#rewindOrigin.at) / 1000;
      target = Math.min(currentTime, Math.max(0, this.#rewindOrigin.time - elapsed * ACTIVE_RATE));
    }
    if (target === currentTime) {
      // At the start boundary (or after an external seek), there may be no new
      // frame to wait for. Keep a low-frequency retry so natural playback cannot
      // move away from the clamp while the hold is still active.
      if (frameMedia) this.#scheduleRewindRetry();
      return;
    }

    if (frameMedia) {
      const wait = { media: frameMedia, id: null };
      this.#frameWait = wait;
      wait.id = frameMedia.requestVideoFrameCallback(() => {
        // A cancelled callback can still fire after a new hold has started.
        if (this.#frameWait !== wait) return;
        this.#frameWait = null;
        this.#rewindTick();
      });
    }
    media.currentTime = target;
  };

  #scheduleRewindRetry() {
    if (this.#rewindTimer !== null || !this.#active) return;
    this.#rewindTimer = setTimeout(() => {
      this.#rewindTimer = null;
      this.#rewindTick();
    }, REWIND_TICK_MS);
  }

  #getFrameMedia(media) {
    if (media?.engineName !== 'hlsjs') return null;
    const frameMedia = media.shadowRoot?.querySelector('video') ?? media;
    return typeof frameMedia.requestVideoFrameCallback === 'function' ? frameMedia : null;
  }

  #clearFrameWait() {
    const wait = this.#frameWait;
    this.#frameWait = null;
    if (wait && typeof wait.media.cancelVideoFrameCallback === 'function') {
      wait.media.cancelVideoFrameCallback(wait.id);
    }
  }

  #onPointerMove = (event) => {
    if (event.pointerId !== this.#pointerId) return;
    if (Math.abs(event.clientX - this.#startX) <= MOVE_THRESHOLD && Math.abs(event.clientY - this.#startY) <= MOVE_THRESHOLD) return;
    this.#cancelLongPress();
    this.#resetPointer();
  };

  #onPointerUp = (event) => {
    if (event.pointerId !== this.#pointerId) return;
    this.#cancelLongPress();
    this.#resetPointer();
  };

  #onPointerCancel = (event) => {
    if (event.pointerId !== this.#pointerId) return;
    this.#cancelLongPress();
    this.#resetPointer();
  };

  #onWindowBlur = () => {
    this.#cancelLongPress();
    this.#resetPointer();
  };

  #cancelLongPress() {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (this.#rewindTimer !== null) {
      clearInterval(this.#rewindTimer);
      clearTimeout(this.#rewindTimer);
      this.#rewindTimer = null;
    }
    this.#clearFrameWait();
    this.#rewindOrigin = null;
    if (!this.#active) return;
    this.#active = false;
    if (this.#direction === 'forward') {
      try {
        this.#rateState?.setPlaybackRate(this.#previousRate);
      } catch (error) {
        if (error?.code !== ERROR_NO_TARGET && error?.code !== ERROR_DESTROYED) throw error;
        if (this.#media) this.#media.playbackRate = this.#previousRate;
      }
    }
    this.toggleAttribute('data-active', false);
    this.textContent = `×${ACTIVE_RATE}`;
  }

  #resetPointer() {
    this.#pointerId = null;
    this.#rateState = null;
    this.#media = null;
  }
}

if (!customElements.get('cms-long-press-rate')) {
  customElements.define('cms-long-press-rate', LongPressRateElement);
}
