import { describe, expect, it } from 'vitest';

import '../videojs/videojs-player.js';

describe('Video.js player entry', () => {
  it('registers a player with the orientation lock feature', async () => {
    const player = document.createElement('cms-video-player');
    expect(player.store.state.orientationLockType).toBe('landscape');

    player.setAttribute('orientation-lock-type', 'auto');
    document.body.append(player);
    await player.updateComplete;

    expect(player.store.state.orientationLockType).toBe('auto');
    player.remove();
  });

  it('puts touch center playback before the preserved fullscreen gesture', () => {
    const skin = document.createElement('cms-video-neutral-skin');
    const centerGestures = skin.shadowRoot.querySelectorAll('media-gesture[type="doubletap"][region="center"]');

    expect(centerGestures).toHaveLength(2);
    expect(centerGestures[0]).toHaveAttribute('action', 'togglePaused');
    expect(centerGestures[0]).toHaveAttribute('pointer', 'touch');
    expect(centerGestures[1]).toHaveAttribute('action', 'toggleFullscreen');
    expect(centerGestures[1]).not.toHaveAttribute('pointer');
  });
});
