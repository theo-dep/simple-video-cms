// hls.js fragment loader wrapper carrying the video session protocol:
// - every MPEG-TS segment request gets the current session (the playlist may
//   carry an expired one after a long pause)
// - while a seek is in progress, segment loads are held so the reset session
//   api call lands before the request at the seek target (the server bans
//   jumps); the owner releases the held load once that reset completes, without
//   waiting for a continuous seek burst to settle
//
// The default hls.js loader class is injected by the caller
// (front/videojs/videojs-player.js) so this module stays free of @videojs imports and
// unit-testable. The wrapper composes the default loader instead of extending
// it: hls.js instantiates one loader per request and drives it through the
// Loader interface (load/abort/destroy/stats/context).

/**
 * @typedef {object} SessionLoaderState
 * @property {string|null} session - Current video session token
 * @property {number} sessionApiAt - Timestamp of last session API call
 * @property {boolean} isSeeking - Whether a seek is in progress
 * @property {SessionLoader|null} pendingLoader - Loader with a deferred segment request
 * @property {Function|null} [onDeferredLoad] - Called after a segment load is deferred so the owner can reset the session and release it
 */

/**
 * @typedef {object} LoaderContext
 * @property {string} url - Request URL
 * @property {string} responseType - Expected response type
 */

/**
 * @typedef {object} LoaderCallbacks
 * @property {Function} onSuccess
 * @property {Function} onError
 * @property {Function} onTimeout
 * @property {Function} [onAbort]
 */

function isSegmentUrl(url) {
  return new URL(url, location.href).pathname.endsWith('.ts');
}

export function withSession(url, session) {
  const segmentUrl = new URL(url, location.href);
  segmentUrl.searchParams.set('session', session);
  return segmentUrl.href;
}

/**
 * Creates a SessionLoader class that wraps the default hls.js loader.
 * @param {SessionLoaderState} state - Shared state owned by the caller (front/component/Video.js)
 * @param {new (config: object) => object} DefaultLoader - The default hls.js loader class
 * @returns {new (config: object) => SessionLoader}
 */
export function createSessionLoaderClass(state, DefaultLoader) {
  return class SessionLoader {
    constructor(config) {
      this.inner = new DefaultLoader(config);
      this.deferred = null;
    }

    get stats() {
      return this.inner.stats;
    }

    get context() {
      return this.inner.context;
    }

    /**
     * @param {LoaderContext} context
     * @param {object} config
     * @param {LoaderCallbacks} callbacks
     */
    load(context, config, callbacks) {
      if (isSegmentUrl(context.url)) {
        // The playlist may carry an expired session (long pause): always send
        // the current one with segment requests
        if (state.session) {
          context.url = withSession(context.url, state.session);
        }
        if (state.isSeeking) {
          // Hold the request until the owner resets the session. The callback
          // runs after pendingLoader is set so it can release the latest load.
          this.deferred = { context, config, callbacks };
          state.pendingLoader = this;
          state.onDeferredLoad?.();
          return;
        }
      }
      this.inner.load(context, config, callbacks);
    }

    abort() {
      if (this.deferred) {
        this.dropDeferred();
        return;
      }
      this.inner.abort();
    }

    destroy() {
      this.dropDeferred();
      this.inner.destroy();
    }

    getCacheAge() {
      return this.inner.getCacheAge();
    }

    getResponseHeader(name) {
      return this.inner.getResponseHeader(name);
    }

    // Release the held segment load once the reset session api call completed.
    // The session may have been renewed while the load was held: never release
    // it with the token captured when the load was deferred.
    release() {
      const deferred = this.deferred;
      if (!deferred) return;
      this.deferred = null;
      if (state.pendingLoader === this) state.pendingLoader = null;
      if (state.session && isSegmentUrl(deferred.context.url)) {
        deferred.context.url = withSession(deferred.context.url, state.session);
      }
      this.inner.load(deferred.context, deferred.config, deferred.callbacks);
    }

    dropDeferred() {
      const deferred = this.deferred;
      if (!deferred) return;
      this.deferred = null;
      if (state.pendingLoader === this) state.pendingLoader = null;
      // Reject the hls.js load promise the same way hls.js aborts a load
      // (INTERNAL_ABORTED, not fatal)
      deferred.callbacks.onAbort?.(this.inner.stats, deferred.context, null);
    }
  };
}
