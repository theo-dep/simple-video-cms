import { html } from 'htm/preact';
import { useEffect, useRef } from 'preact/hooks';
import { createHlsSessionLoader } from 'videojs-player';
import { api } from '../api.js';
import { swApi } from '../store/wb.js';

// Video.js 10 plays HLS through hls.js (MSE), except on Safari where the
// native HLS stack is used: it drops the ?session= query, so the service
// worker re-attaches the session there.
// Feature detection: Safari is the only browser with native HLS support
// (canPlayType returns non-empty for the HLS MIME type).
function supportsNativeHls() {
  const video = document.createElement('video');
  return video.canPlayType('application/vnd.apple.mpegurl') !== '';
}

function notifyVideoSession(videoId, session) {
  if (!session) return;
  swApi.setVideoSession(videoId, session).catch((err) => console.error(err));
}

export default function Video({ videoId }) {
  const mediaRef = useRef(null);
  const playerRef = useRef(null);

  useEffect(() => {
    const media = mediaRef.current;
    const player = playerRef.current;
    if (!media || !player) return;

    // Right-click stays fully disabled on the player (anti-download). Block the
    // contextmenu event in the capture phase on the player element: it never
    // reaches the skin's own context menu in its shadow DOM, and preventDefault
    // keeps the browser menu away too. A bubble-phase preventDefault on the
    // media alone would not stop the skin menu from opening.
    const blockContextMenu = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    player.addEventListener('contextmenu', blockContextMenu, { capture: true });

    let disposed = false;

    // Player state shared with the hls.js session loader
    // (front/videojs/hls-session-loader.js): the loader reads the current session and
    // the seeking flag on every segment request
    const state = {
      session: null,
      sessionApiAt: 0,
      isSeeking: false,
      pendingLoader: null,
    };

    const SessionLoader = createHlsSessionLoader(state);

    function isNativeHls() {
      return media.engineName === 'browser';
    }

    async function ensureVideoSession() {
      if (!state.session) {
        const response = await api.addVideoSession(videoId).catch((err) => console.error(err));
        state.session = response?.json?.session ?? null;
        state.sessionApiAt = Date.now();
        notifyVideoSession(videoId, state.session);
      }
      return state.session;
    }

    // iOS native HLS drops the ?session= query: the worker re-attaches the
    // session, so it must know it before any segment request

    (async () => {
      await customElements.whenDefined('hlsjs-video');
      if (disposed) return;

      // The server requires a session before any segment request, but a hanging request offline must not block playback.
      await Promise.race([ensureVideoSession(), new Promise((resolve) => setTimeout(() => resolve(null), 3000))]);
      if (disposed) return;

      media.source = {
        src: api.videoPlaylistPath(videoId, state.session),
        type: 'application/vnd.apple.mpegurl',
        preferPlayback: supportsNativeHls() ? 'native' : 'mse',
        engine: { hlsJs: { fLoader: SessionLoader } },
      };
    })();

    // After a pause longer than the server session duration, the session is
    // expired: request a fresh one. The loader sends it with the next segment
    // requests, no player reload needed.
    const SESSION_RENEW_AFTER_MS = 50000;

    async function renewExpiredSession() {
      if (!state.session || Date.now() - state.sessionApiAt < SESSION_RENEW_AFTER_MS) return;

      const response = await api.addVideoSession(videoId).catch((err) => console.error(err));
      const session = response?.json?.session ?? null;
      if (!session) return;

      state.session = session;
      notifyVideoSession(videoId, session);
      await api.startVideoSession(videoId, session).catch((err) => console.error(err));
      state.sessionApiAt = Date.now();
    }

    let isSessionStarted = false;
    async function ensureSessionStarted() {
      await renewExpiredSession();

      const session = await ensureVideoSession();
      if (!session) return;
      // Safari may have killed the worker since page load: send the session
      // again so it survives restarts
      notifyVideoSession(videoId, session);
      if (isSessionStarted) return;
      isSessionStarted = true;
      await api.startVideoSession(videoId, session).catch((err) => console.error(err));
      state.sessionApiAt = Date.now();
    }

    media.addEventListener('play', ensureSessionStarted);

    // Playback started offline has no session: create it when the connection
    // is back, the loader above attaches it to the segment requests
    async function recoverVideoSession() {
      if (!state.session) {
        await ensureSessionStarted();
        if (!state.session) return;

        // Native HLS playback (e.g. iPhone) has no loader hook: the playlist must
        // be loaded again for its segment uris to carry the session
        if (isNativeHls()) {
          media.src = api.videoPlaylistPath(videoId, state.session);
        }
      }
    }
    window.addEventListener('online', recoverVideoSession);

    // Hold segment requests during a seek so the reset session api
    // synchronises with it (the server bans jumps): the loader defers them,
    // the reset fires when the seek settles, then the held request is released

    let debounce = null;

    async function onSeekEnd() {
      if (state.session) {
        await api.resetVideoSession(videoId, state.session).catch((err) => console.error(err));
        state.sessionApiAt = Date.now();
      }
      state.isSeeking = false;
      state.pendingLoader?.release();
    }

    function onSeeking() {
      // Native HLS (iPhone, Safari) has no loader to hold segment requests:
      // fire the reset right away to stay ahead of the segment request at the
      // seek target
      if (isNativeHls() && state.session) {
        api.resetVideoSession(videoId, state.session).catch((err) => console.error(err));
        state.sessionApiAt = Date.now();
      }

      state.isSeeking = true;
      clearTimeout(debounce);
      debounce = setTimeout(onSeekEnd, 300);
    }

    media.addEventListener('seeking', onSeeking);

    return () => {
      disposed = true;
      player.removeEventListener('contextmenu', blockContextMenu, { capture: true });
      window.removeEventListener('online', recoverVideoSession);
      media.removeEventListener('play', ensureSessionStarted);
      media.removeEventListener('seeking', onSeeking);
      clearTimeout(debounce);

      if (state.session) {
        api.clearVideoSession(videoId, state.session).catch((err) => console.error(err));
        swApi.setVideoSession(videoId, null).catch((err) => console.error(err));
      }
      state.pendingLoader = null;
      playerRef.current = null;
      mediaRef.current = null;
    };
  }, [videoId]);

  // disableremoteplayback on the media: the skin's Cast and AirPlay buttons read
  // the remote playback availability from the media and hide themselves when
  // it is unsupported, which is what this attribute makes them.
  return html`
    <video-player ref=${playerRef} default-playback-rates="0.25 0.5 0.75 1 1.5 2">
      <video-neutral-skin id="video-player">
        <hlsjs-video ref=${mediaRef} playsinline preload="metadata" disableremoteplayback></hlsjs-video>
      </video-neutral-skin>
    </video-player>
  `;
}
