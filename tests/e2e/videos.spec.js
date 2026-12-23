import { expect, test } from './test.js';
import { login, refresh, uiLogin } from '../../scripts/helpers.js';
import { baseURL } from './base-url.mjs';
import { SEED, e2eUserPassword } from './seed.mjs';

// Seeded dataset (globalSetup): SEED.publicVideoTitle is public, SEED.restrictedVideoTitle is
// restricted to the seeded test user.
async function seededVideos() {
  const anon = await refresh(null, baseURL);
  const publicVideo = anon.videos.find((v) => v.title === SEED.publicVideoTitle);
  if (!publicVideo) throw new Error(`seeded public video "${SEED.publicVideoTitle}" not found in anonymous /api/refresh`);
  return { publicVideo };
}

test.describe('videos', () => {
  // The player mounts only after the lazy Video.js 10 bundle (~8.8 MB with its inline sourcemap in the
  // dev build) is fetched through the CI tunnel; on a slow link that exceeds the default 15 s expect
  // timeout (seen on chromium: h1/player assertions timed out while firefox/webkit passed).
  const PLAYER_TIMEOUT = 45_000;
  // Video.js recognizes double taps within 200 ms; let that window expire before an isolated tap.
  const TAP_SETTLE_MS = 250;

  // Dispatch a touch pointer event on the media at a horizontal ratio of the player width
  // (0 = left edge, 1 = right edge): the long-press gesture splits the player in halves,
  // the left half rewinds and the right half speeds up.
  async function dispatchHold(page, type, ratio) {
    await page.evaluate(
      ({ type, ratio }) => {
        const rect = document.querySelector('#video-player').getBoundingClientRect();
        document.querySelector('hlsjs-video').dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            composed: true,
            pointerId: 1,
            pointerType: 'touch',
            isPrimary: true,
            button: 0,
            clientX: rect.left + rect.width * ratio,
            clientY: rect.top + rect.height / 2,
          })
        );
      },
      { type, ratio }
    );
  }

  test('the home page lists the public seeded video', async ({ page }) => {
    const { publicVideo } = await seededVideos();
    await page.goto('/');
    await expect(page.locator('.video-title', { hasText: publicVideo.title }).first()).toBeVisible();
  });

  test('the public video page renders the player', async ({ page }) => {
    test.slow(); // the lazy Video.js 10 bundle can take a while through the tunnel
    const { publicVideo } = await seededVideos();
    await page.goto(`/video/${publicVideo.id}`);
    // the h1 sits inside the Suspense boundary of the lazy Video component: it only enters the DOM
    // once the Video.js bundle has loaded and the loader is gone — wait for the player first, then
    // the title is already there
    // the stable selector is the id of the <cms-video-neutral-skin> element: the player
    // and media elements are display:contents and have no box of their own
    await expect(page.locator('#video-player')).toBeVisible({ timeout: PLAYER_TIMEOUT });
    await expect(page.locator('cms-video-player')).toHaveCSS('display', 'contents');
    expect(await page.locator('cms-video-player').evaluate((player) => player.store.state.orientationLockType)).toBe('auto');
    await expect(page.locator('cms-long-press-rate')).toBeAttached();
    await expect(page.locator('cms-rotation-fullscreen')).toBeAttached();
    await expect(page.locator('#video-player')).toHaveCSS('user-select', 'none');
    await expect(page.locator('hlsjs-video')).toHaveCSS('user-select', 'none');
    const nativeVideoStyles = await page.locator('hlsjs-video').evaluate((media) => {
      const video = media.shadowRoot?.querySelector('video[part~="video"]');
      if (!video) return null;
      const style = getComputedStyle(video);
      return { userSelect: style.userSelect, callout: style.getPropertyValue('-webkit-touch-callout') };
    });
    expect(nativeVideoStyles?.userSelect).toBe('none');
    // -webkit-touch-callout is iOS-Safari-only: desktop WebKit drops the declaration and returns an empty computed value.
    // Keep the computed-style check for engines that support it; the rule text itself is pinned by the unit tests.
    if (await page.evaluate(() => CSS.supports('-webkit-touch-callout', 'none'))) {
      const callout = await page.locator('#video-player').evaluate((player) => getComputedStyle(player).getPropertyValue('-webkit-touch-callout'));
      expect(callout).toBe('none');
      expect(nativeVideoStyles?.callout).toBe('none');
    }
    await expect(page.locator('h1')).toHaveText(publicVideo.title);
    // anonymous visitors must not get the restricted view
    await expect(page.getByText('Access Restricted')).toHaveCount(0);
  });

  test.describe('touch playback', () => {
    test.use({ hasTouch: true });

    test('a short tap shows controls and a center double tap toggles play and pause', async ({ page }) => {
      test.slow();
      const { publicVideo } = await seededVideos();
      await page.goto(`/video/${publicVideo.id}`);
      await expect(page.locator('#video-player')).toBeVisible({ timeout: PLAYER_TIMEOUT });
      await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.playbackRateAvailability === 'available');
      const box = await page.locator('#video-player').boundingBox();
      if (!box) throw new Error('video player has no box');
      const centerX = box.x + box.width / 2;
      // Regions are horizontal: stay above the centered play button, which is interactive and ignored by the recognizer.
      const gestureY = box.y + box.height / 4;
      const doubleTapCenter = async () => {
        await page.touchscreen.tap(centerX, gestureY);
        await page.touchscreen.tap(centerX, gestureY);
      };

      await doubleTapCenter();
      await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.paused === false, null, {
        timeout: PLAYER_TIMEOUT,
      });

      // Let the preceding double tap settle before testing an isolated tap.
      await page.waitForTimeout(TAP_SETTLE_MS);
      await page.evaluate(() => document.querySelector('cms-video-player').store.state.toggleControls(false));
      await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.controlsVisible === false);
      await page.touchscreen.tap(box.x + box.width * 0.25, gestureY);
      await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.controlsVisible === true);
      expect(await page.locator('cms-video-player').evaluate((player) => player.store.state.paused)).toBe(false);

      await doubleTapCenter();
      await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.paused === true, null, {
        timeout: PLAYER_TIMEOUT,
      });
    });
  });

  test('long press on the right half sets rate 2 and restores the previous rate', async ({ page }) => {
    test.slow();
    const { publicVideo } = await seededVideos();
    await page.goto(`/video/${publicVideo.id}`);
    await expect(page.locator('#video-player')).toBeVisible({ timeout: PLAYER_TIMEOUT });
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.playbackRateAvailability === 'available', null, {
      timeout: PLAYER_TIMEOUT,
    });
    // Firefox defers playbackRate changes to defaultPlaybackRate while readyState is HAVE_NOTHING and fires no ratechange.
    // Wait for metadata so the store observes the new rate through ratechange on every engine.
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.duration > 0, null, { timeout: PLAYER_TIMEOUT });
    await page.evaluate(() => document.querySelector('cms-video-player').store.state.setPlaybackRate(1.5));
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.playbackRate === 1.5, null, { timeout: PLAYER_TIMEOUT });

    await dispatchHold(page, 'pointerdown', 0.75);
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.playbackRate === 2, null, { timeout: PLAYER_TIMEOUT });
    await expect(page.locator('cms-long-press-rate')).toHaveAttribute('data-active');

    await dispatchHold(page, 'pointerup', 0.75);
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.playbackRate === 1.5, null, { timeout: PLAYER_TIMEOUT });
    await expect(page.locator('cms-long-press-rate')).not.toHaveAttribute('data-active');
  });

  test('long press on the left half rewinds and stops on release', async ({ page }) => {
    test.slow();
    const { publicVideo } = await seededVideos();
    await page.goto(`/video/${publicVideo.id}`);
    await expect(page.locator('#video-player')).toBeVisible({ timeout: PLAYER_TIMEOUT });
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.playbackRateAvailability === 'available', null, {
      timeout: PLAYER_TIMEOUT,
    });
    // Rewind needs a position to rewind from: seek into the video first (paused, so the position only moves
    // through the gesture) and wait for the seek to settle. Derive the target from the real fixture duration.
    await page.waitForFunction(() => document.querySelector('cms-video-player')?.store.state.duration > 0, null, { timeout: PLAYER_TIMEOUT });
    const duration = await page.locator('cms-video-player').evaluate((player) => player.store.state.duration);
    expect(duration).toBeGreaterThan(2);
    const target = duration / 2;
    await page.evaluate((time) => document.querySelector('cms-video-player').store.state.seek(time), target);
    await page.waitForFunction((time) => Math.abs(document.querySelector('cms-video-player')?.store.state.currentTime - time) < 0.5, target, {
      timeout: PLAYER_TIMEOUT,
    });

    await dispatchHold(page, 'pointerdown', 0.25);
    await page.waitForFunction((time) => document.querySelector('cms-video-player')?.store.state.currentTime < time - 0.5, target, {
      timeout: PLAYER_TIMEOUT,
    });
    await expect(page.locator('cms-long-press-rate')).toHaveAttribute('data-active');
    await expect(page.locator('cms-long-press-rate')).toHaveText('« ×2');
    // rewinding seeks, it does not change the playback rate
    expect(await page.locator('cms-video-player').evaluate((player) => player.store.state.playbackRate)).toBe(1);

    await dispatchHold(page, 'pointerup', 0.25);
    await expect(page.locator('cms-long-press-rate')).not.toHaveAttribute('data-active');
    // The last tick can already have dispatched a seek when pointerup clears the timer. Wait for that seek
    // and the store sync to settle before checking that no further rewind ticks move the position.
    await page.waitForFunction(
      () => {
        const player = document.querySelector('cms-video-player');
        const media = document.querySelector('hlsjs-video')?.shadowRoot?.querySelector('video');
        return media && !media.seeking && Math.abs(player?.store.state.currentTime - media.currentTime) < 0.01;
      },
      null,
      { timeout: PLAYER_TIMEOUT }
    );
    const atRelease = await page.locator('cms-video-player').evaluate((player) => player.store.state.currentTime);
    // once the in-flight seek has settled, any position change within 500 ms means the rewind did not stop
    // (waitForFunction rejects on timeout, which is the expected outcome)
    const movedAfterRelease = await page
      .waitForFunction((at) => document.querySelector('cms-video-player')?.store.state.currentTime !== at, atRelease, { timeout: 500 })
      .then(() => true)
      .catch(() => false);
    expect(movedAfterRelease).toBe(false);
  });

  test('the restricted seeded video is hidden from anonymous visitors and playable by the test user', async ({ page }) => {
    test.slow(); // the lazy video.js chunk can take a while through the tunnel
    // find the restricted video id as the seeded user
    const user = await refresh(await login(SEED.userUsername, e2eUserPassword(), baseURL), baseURL);
    const restrictedVideo = user.videos.find((v) => v.title === SEED.restrictedVideoTitle);
    if (!restrictedVideo) throw new Error(`seeded restricted video "${SEED.restrictedVideoTitle}" not found for the test user`);

    // anonymous: not in the list, and the page shows the restricted view
    await page.goto(`/video/${restrictedVideo.id}`);
    await expect(page.getByText('Access Restricted')).toBeVisible();

    // logged-in test user: the page renders — wait for the player first (the h1 is inside the
    // Suspense boundary and only appears once the video.js chunk has loaded)
    await uiLogin(page, SEED.userUsername, e2eUserPassword());
    await page.goto(`/video/${restrictedVideo.id}`);
    await expect(page.locator('#video-player')).toBeVisible({ timeout: PLAYER_TIMEOUT });
    await expect(page.locator('h1')).toHaveText(restrictedVideo.title);
  });

  test('playlist and segment requests follow the video-session protocol', async ({ page }) => {
    const { publicVideo } = await seededVideos();
    const video = publicVideo;
    const referer = `${baseURL}/video/${video.id}`;
    const playlistUrl = `/api/video/${video.id}/playlist`;

    // no session param -> 400
    let res = await page.request.get(playlistUrl, { headers: { referer } });
    expect(res.status()).toBe(400);

    // unknown session -> 401
    res = await page.request.get(`${playlistUrl}?session=0123456789abcdef0123456789abcdef`, { headers: { referer } });
    expect(res.status()).toBe(401);

    // create a video session (video-page referer required)
    const addRes = await page.request.post(`/api/add-video-session/${video.id}`, { headers: { referer } });
    expect(addRes.status()).toBe(200);
    const { session } = await addRes.json();
    expect(session).toBeTruthy();

    // no video-page referer -> 403
    res = await page.request.get(`${playlistUrl}?session=${session}`);
    expect(res.status()).toBe(403);

    // playlist with referer + session -> 200, every segment line carries the session
    res = await page.request.get(`${playlistUrl}?session=${session}`, { headers: { referer } });
    expect(res.status()).toBe(200);
    const playlist = await res.text();
    expect(playlist).toContain('#EXTM3U');
    const segmentLine = playlist
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.includes('.ts'));
    expect(segmentLine, 'playlist has a segment line').toBeTruthy();
    expect(segmentLine).toContain(`session=${session}`);

    const segmentPath = `/api/video/${video.id}/${segmentLine.split('?')[0]}`;

    // segment without session -> 400
    res = await page.request.get(segmentPath, { headers: { referer } });
    expect(res.status()).toBe(400);

    // segment with a Range header -> 403 (anti-download rule)
    res = await page.request.get(`${segmentPath}?session=${session}`, { headers: { referer, range: 'bytes=0-1023' } });
    expect(res.status()).toBe(403);

    // segment with referer + session -> 200 with content
    res = await page.request.get(`${segmentPath}?session=${session}`, { headers: { referer } });
    expect(res.status()).toBe(200);
    expect((await res.body()).length).toBeGreaterThan(0);

    // start the session (user pressed play), then clear it (page left)
    res = await page.request.post(`/api/start-video-session/${video.id}`, { form: { session }, headers: { referer } });
    expect(res.status()).toBe(200);
    res = await page.request.post(`/api/clear-video-session/${video.id}`, { form: { session } });
    expect(res.status()).toBe(200);
  });
});
