// Video.js 10 player entry: registers the custom player with orientation lock,
// Neutral skin, mobile behaviors and hls.js media, and exposes the session loader factory.
// In dev the back serves this file raw and the importmap in front/index.html
// resolves the @videojs/* imports (see scripts/gen-importmap.mjs).
// In prod rollup builds it as a standalone bundle (front/rollup.config.js),
// external to the main bundle.
import { createPlayer, orientationLockFeature } from '@videojs/html';
import { NeutralVideoSkinElement, videoFeatures } from '@videojs/html/video';
import '@videojs/html/video/neutral-skin';
import '@videojs/html/media/hlsjs-video';
import { Hls } from '@videojs/hlsjs-video';
import { createSessionLoaderClass } from './hls-session-loader.js';
import './long-press-rate.js';
import './rotation-fullscreen.js';

// Neutral registers its center double tap before slotted gestures, so adding
// another binding cannot replace it. Clone the exported skin template and put
// the touch-specific playback binding first; mouse and pen keep fullscreen.
function createCmsNeutralSkinTemplate() {
  if (!NeutralVideoSkinElement.template) return null;
  const template = document.createElement('template');
  template.content.append(NeutralVideoSkinElement.template.content.cloneNode(true));
  const centerFullscreen = template.content.querySelector('media-gesture[type="doubletap"][action="toggleFullscreen"][region="center"]');
  if (!centerFullscreen) throw new Error('Neutral center double-tap gesture not found');

  const centerPlayback = document.createElement('media-gesture');
  centerPlayback.setAttribute('type', 'doubletap');
  centerPlayback.setAttribute('action', 'togglePaused');
  centerPlayback.setAttribute('pointer', 'touch');
  centerPlayback.setAttribute('region', 'center');
  centerFullscreen.before(centerPlayback);
  return template;
}

class CmsVideoNeutralSkinElement extends NeutralVideoSkinElement {
  static tagName = 'cms-video-neutral-skin';
  static template = createCmsNeutralSkinTemplate();
}

const { PlayerElement: CmsVideoPlayerElement } = createPlayer({
  features: [...videoFeatures, orientationLockFeature],
});

if (!customElements.get('cms-video-player')) {
  customElements.define('cms-video-player', CmsVideoPlayerElement);
}
if (!customElements.get('cms-video-neutral-skin')) {
  customElements.define('cms-video-neutral-skin', CmsVideoNeutralSkinElement);
}

export function createHlsSessionLoader(state) {
  const DefaultLoader = Hls.DefaultConfig.fLoader ?? Hls.DefaultConfig.loader;
  return createSessionLoaderClass(state, DefaultLoader);
}
