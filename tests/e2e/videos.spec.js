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
    // the stable selector is the id of the <video-neutral-skin> element: the player
    // and media elements are display:contents and have no box of their own
    await expect(page.locator('#video-player')).toBeVisible({ timeout: PLAYER_TIMEOUT });
    await expect(page.locator('h1')).toHaveText(publicVideo.title);
    // anonymous visitors must not get the restricted view
    await expect(page.getByText('Access Restricted')).toHaveCount(0);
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
