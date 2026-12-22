import { html } from 'htm/preact';
import { useEffect, useRef } from 'preact/hooks';
import { createHlsSessionLoader } from 'videojs-player';
import { api } from '../api.js';
import { swApi } from '../store/wb.js';

// Video.js 10 plays HLS through hls.js (MSE) whenever the browser supports it:
// the adapter falls back to the native HLS stack by itself when MSE is
// unavailable (iOS). Native HLS is never preferred: browsers whose native
// stack exists (Chromium answers "maybe" to canPlayType(HLS)) fetch segments
// with a Range header, which the server rejects with 403 (anti-download rule),
// and native HLS drops the ?session= query on iOS, so the service worker
// re-attaches the session there.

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
    let sessionCreation = null;
    let isSessionStarted = false;

    // Player state shared with the hls.js session loader
    // (front/videojs/hls-session-loader.js): the loader reads the current session and
    // seeking flag, and reports deferred segment requests through onDeferredLoad
    let seekReset = null;
    const state = {
      session: null,
      sessionApiAt: 0,
      isSeeking: false,
      pendingLoader: null,
      onDeferredLoad,
    };

    const SessionLoader = createHlsSessionLoader(state);

    function isNativeHls() {
      return media.engineName === 'browser';
    }

    function createVideoSession() {
      if (disposed) return Promise.resolve(null);
      if (sessionCreation) return sessionCreation;

      sessionCreation = (async () => {
        const response = await api.addVideoSession(videoId).catch((err) => console.error(err));
        const session = response?.json?.session ?? null;
        if (!session) return null;

        // The component may have been unmounted while the request was pending.
        // Do not publish a session that the cleanup could not see.
        if (disposed) {
          await api.clearVideoSession(videoId, session).catch((err) => console.error(err));
          return null;
        }

        state.session = session;
        state.sessionApiAt = Date.now();
        isSessionStarted = false;
        notifyVideoSession(videoId, session);
        return session;
      })().finally(() => {
        sessionCreation = null;
      });

      return sessionCreation;
    }

    function ensureVideoSession() {
      if (disposed) return Promise.resolve(null);
      return state.session ? Promise.resolve(state.session) : createVideoSession();
    }

    // iOS native HLS drops the ?session= query: the worker re-attaches the
    // session, so it must know it before any segment request

    (async () => {
      await customElements.whenDefined('hlsjs-video');
      if (disposed) return;

      // The server requires a session before any segment request, but a hanging request offline must not block playback.
      const initialSession = ensureVideoSession();
      const session = await Promise.race([initialSession, new Promise((resolve) => setTimeout(() => resolve(null), 3000))]);
      if (disposed) return;

      const sessionlessSource = api.videoPlaylistPath(videoId, null);
      media.source = {
        src: api.videoPlaylistPath(videoId, state.session),
        type: 'application/vnd.apple.mpegurl',
        // Prefer MSE (hls.js): the adapter falls back to native HLS on its own
        // when MSE is unavailable (iOS). Never prefer native: its media stack
        // sends Range headers on segment requests, rejected with 403.
        preferPlayback: 'mse',
        engine: { hlsJs: { fLoader: SessionLoader } },
      };

      if (!session) {
        initialSession
          .then((lateSession) => {
            if (disposed || !lateSession || state.session !== lateSession) return;
            // The timeout won the race. Updating only src keeps the source type
            // and engine options, and lets Video.js reuse the current engine.
            if (media.source?.src === sessionlessSource) {
              media.src = api.videoPlaylistPath(videoId, lateSession);
            }
          })
          .catch((err) => console.error(err));
      }
    })();

    // After a pause longer than the server session duration, the session is
    // expired: request a fresh one. The loader sends it with the next segment
    // requests, no player reload needed.
    const SESSION_RENEW_AFTER_MS = 50000;

    async function renewExpiredSession() {
      if (disposed || !state.session || Date.now() - state.sessionApiAt < SESSION_RENEW_AFTER_MS) return;
      await createVideoSession();
    }

    async function ensureSessionStarted() {
      await renewExpiredSession();

      const session = await ensureVideoSession();
      if (disposed || !session) return;
      // The worker may have been killed since page load: send the session
      // again so it survives restarts
      notifyVideoSession(videoId, session);
      if (isSessionStarted) return;
      isSessionStarted = true;
      await api.startVideoSession(videoId, session).catch((err) => console.error(err));
      if (!disposed && state.session === session) {
        state.sessionApiAt = Date.now();
      }
    }

    media.addEventListener('play', ensureSessionStarted);

    // Playback started offline has no session: create it when the connection
    // is back, the loader above attaches it to the segment requests
    async function recoverVideoSession() {
      if (disposed || state.session) return;
      await ensureSessionStarted();
      if (disposed || !state.session) return;

      // Native HLS playback (e.g. iPhone) has no loader hook: the playlist must
      // be loaded again for its segment uris to carry the session
      if (isNativeHls()) {
        media.src = api.videoPlaylistPath(videoId, state.session);
      }
    }
    window.addEventListener('online', recoverVideoSession);

    // Hold each segment request only until its session reset completes. Waiting
    // for the whole seek burst would starve a long-press rewind: repeated seeks
    // keep postponing the 300 ms debounce, so an unbuffered target can never
    // load. Resetting before every deferred request also keeps arbitrary seek
    // bursts from being counted as jumps.

    let debounce = null;

    async function resetSession() {
      if (disposed || !state.session) return;
      const session = state.session;
      await api.resetVideoSession(videoId, session).catch((err) => console.error(err));
      if (!disposed && state.session === session) {
        state.sessionApiAt = Date.now();
      }
    }

    function releasePendingLoader() {
      state.isSeeking = false;
      state.pendingLoader?.release();
    }

    function onDeferredLoad() {
      // Loaders replaced while this reset is in flight are abandoned by hls.js;
      // release only the latest one when the reset completes.
      if (disposed || seekReset) return;
      seekReset = resetSession().then(() => {
        seekReset = null;
        releasePendingLoader();
      });
    }

    async function onSeekEnd() {
      // Resynchronise once the seek burst settles too, after any reset that is
      // already releasing a deferred segment load.
      if (seekReset) await seekReset;
      await resetSession();
      releasePendingLoader();
    }

    function onSeeking() {
      // Native HLS (iPhone, iPad) has no loader to hold segment requests: the
      // reset must stay ahead of the segment request at the seek target. Fire
      // it on the first seek of a burst only — a reset sets last_segment = -1,
      // so the next segment request is accepted without a jump check. During
      // the burst of repeated long-press seeks, the debounced reset at the end
      // is enough: consecutive segment fetches stay adjacent and never count as
      // jumps.
      if (isNativeHls() && !state.isSeeking && state.session) {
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

      const session = state.session;
      state.session = null;
      isSessionStarted = false;
      if (session) {
        api.clearVideoSession(videoId, session).catch((err) => console.error(err));
      }
      swApi.setVideoSession(videoId, null).catch((err) => console.error(err));
      state.isSeeking = false;
      state.onDeferredLoad = null;
      state.pendingLoader = null;
      playerRef.current = null;
      mediaRef.current = null;
    };
  }, [videoId]);

  // disableremoteplayback on the media: the skin's Cast and AirPlay buttons read
  // the remote playback availability from the media and hide themselves when
  // it is unsupported, which is what this attribute makes them.
  return html`
    <cms-video-player ref=${playerRef} default-playback-rates="0.25 0.5 0.75 1 1.5 2" orientation-lock-type="auto">
      <cms-video-neutral-skin id="video-player">
        <hlsjs-video ref=${mediaRef} playsinline preload="metadata" disableremoteplayback></hlsjs-video>
        <cms-long-press-rate></cms-long-press-rate>
        <cms-rotation-fullscreen enter-on-rotate exit-on-rotate></cms-rotation-fullscreen>
      </cms-video-neutral-skin>
    </cms-video-player>
  `;
}
