import { render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const currentUrl = vi.hoisted(() => ({ value: '/' }));
const capturedRoutes = vi.hoisted(() => ({ list: [] }));
const initWorkboxMock = vi.hoisted(() => vi.fn());
const enableVideoCachingMock = vi.hoisted(() => vi.fn());
const disableVideoCachingMock = vi.hoisted(() => vi.fn());
const refreshCachedVideosMock = vi.hoisted(() => vi.fn());
const replayBookmarksMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  LocationProvider: ({ children }) => children,
  Router: ({ children }) => {
    [children].flat().forEach((child) => {
      if (child?.props) {
        // the lazy stub carries its loader so tests can exercise it
        capturedRoutes.list.push({ props: child.props, loader: child.type?.loader });
      }
    });
    return null;
  },
  lazy: (loader) => {
    const LazyRoute = () => null;
    LazyRoute.loader = loader;
    return LazyRoute;
  },
  useLocation: () => ({ url: currentUrl.value, route: routeMock }),
}));

vi.mock('../store/auth.js', () => ({
  firstRefreshed: { value: false },
  user: {
    id: { value: null },
    name: { value: '' },
    isLogged: { value: false },
    isAdmin: { value: false },
    videos: { value: [] },
  },
}));

vi.mock('../store/redirect.js', () => ({
  previousRoute: { value: '' },
}));

vi.mock('../store/wb.js', () => ({
  swControllerVersion: { value: 0 },
  swReady: { value: false },
  wb: { value: null },
  initWorkbox: (...args) => initWorkboxMock(...args),
  swApi: {
    replayBookmarks: (...args) => replayBookmarksMock(...args),
  },
}));

vi.mock('../store/cache.js', () => ({
  enableVideoCaching: (...args) => enableVideoCachingMock(...args),
  disableVideoCaching: (...args) => disableVideoCachingMock(...args),
  refreshCachedVideos: (...args) => refreshCachedVideosMock(...args),
}));

// Pages are stubbed with text markers so the lazy loaders can be exercised
// without pulling in the real page trees (api, stores, service worker, ...).
vi.mock('../pages/Home.js', () => ({ default: () => 'page:home' }));
vi.mock('../pages/Login.js', () => ({ default: () => 'page:login' }));
vi.mock('../pages/Bookmarks.js', () => ({ default: () => 'page:bookmarks' }));
vi.mock('../pages/Downloads.js', () => ({ default: () => 'page:downloads' }));
vi.mock('../pages/UserAccount.js', () => ({ default: () => 'page:user-account' }));
vi.mock('../pages/Logout.js', () => ({ default: () => 'page:logout' }));
vi.mock('../pages/ResetPassword.js', () => ({ default: () => 'page:reset-password' }));
vi.mock('../pages/WatchVideo.js', () => ({ default: () => 'page:watch-video' }));
vi.mock('../pages/Forbidden.js', () => ({ default: () => 'page:forbidden' }));
vi.mock('../pages/NotFound.js', () => ({ default: () => 'page:not-found' }));
vi.mock('../pages/AdminDashboard.js', () => ({ default: () => 'page:admin-dashboard' }));
vi.mock('../pages/AdminVideoList.js', () => ({ default: () => 'page:admin-video-list' }));
vi.mock('../pages/AdminNewVideo.js', () => ({ default: () => 'page:admin-new-video' }));
vi.mock('../pages/AdminVideoSettings.js', () => ({ default: () => 'page:admin-video-settings' }));
vi.mock('../pages/AdminUserList.js', () => ({ default: () => 'page:admin-user-list' }));
vi.mock('../pages/AdminNewUser.js', () => ({
  default: () => 'page:new-user:default',
  AdminNewUser: () => 'page:new-user:AdminNewUser',
  AdminNewAdmin: () => 'page:new-user:AdminNewAdmin',
}));
vi.mock('../pages/AdminUserSettings.js', () => ({
  default: () => 'page:user-settings:default',
  AdminUserSettings: () => 'page:user-settings:AdminUserSettings',
  AdminAdminSettings: () => 'page:user-settings:AdminAdminSettings',
}));
vi.mock('../pages/AdminAdminList.js', () => ({ default: () => 'page:admin-admin-list' }));
vi.mock('../pages/AdminGroupList.js', () => ({ default: () => 'page:admin-group-list' }));
vi.mock('../pages/AdminNewGroup.js', () => ({ default: () => 'page:admin-new-group' }));
vi.mock('../pages/AdminGroupSettings.js', () => ({ default: () => 'page:admin-group-settings' }));

vi.mock('../component/Redirect.js', () => ({
  Redirect: () => null,
}));

import { App } from '../component/App.js';
import { firstRefreshed, user } from '../store/auth.js';
import { previousRoute } from '../store/redirect.js';

const expectedPaths = [
  '/',
  '/login',
  '/bookmarks',
  '/downloads',
  '/user-account',
  '/logout',
  '/reset-password',
  '/reset-password/:username',
  '/watch-video/:videoId',
  '/video/:videoId',
  '/403',
  'default',
  '/admin',
  '/admin/video-list',
  '/admin/new-video',
  '/admin/video-settings/:videoId',
  '/admin/user-list',
  '/admin/new-user',
  '/admin/new-admin',
  '/admin/user-settings/:userId',
  '/admin/admin-settings/:adminId',
  '/admin/admin-list',
  '/admin/group-list',
  '/admin/new-group',
  '/admin/group-settings/:groupId',
];

// which page module each lazy route must resolve to (named export for the
// adminLazyNamed routes)
const expectedMarkers = {
  '/': 'page:home',
  '/login': 'page:login',
  '/bookmarks': 'page:bookmarks',
  '/downloads': 'page:downloads',
  '/user-account': 'page:user-account',
  '/logout': 'page:logout',
  '/reset-password': 'page:reset-password',
  '/reset-password/:username': 'page:reset-password',
  '/video/:videoId': 'page:watch-video',
  '/403': 'page:forbidden',
  default: 'page:not-found',
  '/admin': 'page:admin-dashboard',
  '/admin/video-list': 'page:admin-video-list',
  '/admin/new-video': 'page:admin-new-video',
  '/admin/video-settings/:videoId': 'page:admin-video-settings',
  '/admin/user-list': 'page:admin-user-list',
  '/admin/new-user': 'page:new-user:AdminNewUser',
  '/admin/new-admin': 'page:new-user:AdminNewAdmin',
  '/admin/user-settings/:userId': 'page:user-settings:AdminUserSettings',
  '/admin/admin-settings/:adminId': 'page:user-settings:AdminAdminSettings',
  '/admin/admin-list': 'page:admin-admin-list',
  '/admin/group-list': 'page:admin-group-list',
  '/admin/new-group': 'page:admin-new-group',
  '/admin/group-settings/:groupId': 'page:admin-group-settings',
};

describe('App', () => {
  beforeEach(() => {
    routeMock.mockReset();
    currentUrl.value = '/';
    capturedRoutes.list = [];
    initWorkboxMock.mockReset().mockResolvedValue();
    enableVideoCachingMock.mockReset();
    disableVideoCachingMock.mockReset();
    refreshCachedVideosMock.mockReset().mockResolvedValue();
    replayBookmarksMock.mockReset().mockResolvedValue();
    firstRefreshed.value = false;
    user.isLogged.value = false;
    user.isAdmin.value = false;
    previousRoute.value = '';
  });

  afterEach(() => {
    delete navigator.serviceWorker;
    document.getElementById('boot-loader')?.remove();
  });

  it('renders nothing and no route while the first refresh is pending', () => {
    const { container } = render(h(App, {}));

    expect(container.innerHTML).toBe('');
    expect(capturedRoutes.list).toEqual([]);
  });

  it('registers all the routes once refreshed', () => {
    firstRefreshed.value = true;

    render(h(App, {}));

    expect(capturedRoutes.list.map((route) => route.props.path ?? 'default')).toEqual(expectedPaths);
    const redirect = capturedRoutes.list.find((route) => route.props.path === '/watch-video/:videoId');
    expect(redirect.props.to).toBe('/video/:videoId');
    // the redirect is not a lazy route: it has no loader
    expect(redirect.loader).toBeUndefined();
  });

  it('loads every lazy route module through its loader', async () => {
    firstRefreshed.value = true;
    user.isLogged.value = true;
    user.isAdmin.value = true;

    render(h(App, {}));

    const lazyRoutes = capturedRoutes.list.filter((route) => route.loader);
    expect(lazyRoutes).toHaveLength(24);

    for (const route of lazyRoutes) {
      const path = route.props.path ?? 'default';
      const mod = await route.loader();
      expect(typeof mod.default).toBe('function');

      const { container, unmount } = render(h(mod.default, {}));
      expect(container.textContent).toBe(expectedMarkers[path]);
      unmount();
    }

    // the user and admin guards let a logged in admin through: no redirect
    expect(routeMock).not.toHaveBeenCalled();
  });

  it('removes the boot loader once refreshed', () => {
    const bootLoader = document.createElement('div');
    bootLoader.id = 'boot-loader';
    document.body.appendChild(bootLoader);
    firstRefreshed.value = true;

    render(h(App, {}));

    expect(document.getElementById('boot-loader')).not.toBeInTheDocument();
  });

  it('keeps the boot loader while the first refresh is pending', () => {
    const bootLoader = document.createElement('div');
    bootLoader.id = 'boot-loader';
    document.body.appendChild(bootLoader);
    firstRefreshed.value = false;

    render(h(App, {}));

    expect(document.getElementById('boot-loader')).toBeInTheDocument();
  });

  it('enables video caching and refreshes cached videos for a logged in user', async () => {
    firstRefreshed.value = true;
    user.isLogged.value = true;

    render(h(App, {}));

    await waitFor(() => {
      expect(initWorkboxMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(enableVideoCachingMock).toHaveBeenCalled();
    });
    expect(refreshCachedVideosMock).toHaveBeenCalled();
    expect(disableVideoCachingMock).not.toHaveBeenCalled();
  });

  it('disables video caching for an anonymous user', async () => {
    firstRefreshed.value = true;
    user.isLogged.value = false;

    render(h(App, {}));

    await waitFor(() => {
      expect(initWorkboxMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(disableVideoCachingMock).toHaveBeenCalled();
    });
    expect(enableVideoCachingMock).not.toHaveBeenCalled();
    expect(refreshCachedVideosMock).not.toHaveBeenCalled();
  });

  it('unregisters only the legacy v1 service worker', async () => {
    const unregisterLegacy = vi.fn();
    const unregisterCurrent = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: () =>
          Promise.resolve([
            { active: { scriptURL: 'https://example.com/videoserviceworker.js' }, unregister: unregisterLegacy },
            { active: { scriptURL: 'https://example.com/sw.js' }, unregister: unregisterCurrent },
            { active: null, unregister: vi.fn() },
          ]),
      },
    });
    firstRefreshed.value = true;

    render(h(App, {}));

    await waitFor(() => {
      expect(unregisterLegacy).toHaveBeenCalled();
    });
    expect(unregisterCurrent).not.toHaveBeenCalled();
  });

  it('replays the queued bookmarks through the offline watcher', async () => {
    firstRefreshed.value = true;

    render(h(App, {}));

    await waitFor(() => {
      expect(replayBookmarksMock).toHaveBeenCalled();
    });
  });

  describe('RedirectUpdater', () => {
    it('stores the current url as previous route', () => {
      firstRefreshed.value = true;
      currentUrl.value = '/video/5';

      render(h(App, {}));

      expect(previousRoute.value).toBe('/video/5');
    });

    it('stores the url with its query string', () => {
      firstRefreshed.value = true;
      currentUrl.value = '/video/5?search=abc';

      render(h(App, {}));

      expect(previousRoute.value).toBe('/video/5?search=abc');
    });

    it.each(['/login', '/login?next=/video/1', '/logout', '/reset-password', '/reset-password/bob', '/403'])(
      'does not store the excluded route %s',
      (url) => {
        firstRefreshed.value = true;
        currentUrl.value = url;
        previousRoute.value = '/video/1';

        render(h(App, {}));

        expect(previousRoute.value).toBe('/video/1');
      }
    );
  });
});
