// Video.js 10 player entry: registers the custom player with orientation lock,
// Neutral skin, mobile behaviors and hls.js media, and exposes the session loader factory.
// In dev the back serves this file raw and the importmap in front/index.html
// resolves the @videojs/* imports (see scripts/gen-importmap.mjs).
// In prod rollup builds it as a standalone bundle (front/rollup.config.js),
// external to the main bundle.
import { createPlayer, orientationLockFeature } from '@videojs/html';
import { videoFeatures } from '@videojs/html/video';
import '@videojs/html/video/neutral-skin';
import '@videojs/html/media/hlsjs-video';
import { Hls } from '@videojs/hlsjs-video';
import { createSessionLoaderClass } from './hls-session-loader.js';
import './long-press-rate.js';
import './rotation-fullscreen.js';

const { PlayerElement: CmsVideoPlayerElement } = createPlayer({
  features: [...videoFeatures, orientationLockFeature],
});

if (!customElements.get('cms-video-player')) {
  customElements.define('cms-video-player', CmsVideoPlayerElement);
}

export function createHlsSessionLoader(state) {
  const DefaultLoader = Hls.DefaultConfig.fLoader ?? Hls.DefaultConfig.loader;
  return createSessionLoaderClass(state, DefaultLoader);
}
