import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Hoisted state for workbox-window mock
const wbState = vi.hoisted(() => {
  return {
    instances: [],
    messageSWMock: vi.fn(),
    // Per-test override for the Workbox constructor
    workboxImpl: null,
  };
});

vi.mock('workbox-window', () => {
  class Workbox {
    constructor(...args) {
      const impl = wbState.workboxImpl;
      if (impl) {
        const instance = impl(...args);
        Object.assign(this, instance);
      } else {
        this.addEventListener = vi.fn();
        this.register = vi.fn().mockResolvedValue({});
        this.messageSkipWaiting = vi.fn();
      }
      wbState.instances.push(this);
    }
  }
  return {
    Workbox,
    messageSW: wbState.messageSWMock,
  };
});

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: confirmMock,
}));

// Helper to dynamically import wb.js with fresh module state
async function importWb() {
  vi.resetModules();
  return await import('../store/wb.js');
}

beforeEach(() => {
  vi.clearAllMocks();
  wbState.instances.length = 0;
  wbState.workboxImpl = null;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});

  // Set up a default serviceWorker (jsdom doesn't have one)
  setupServiceWorker(null, null);
});

// Helper to set up a fake serviceWorker
function setupServiceWorker(controller = null, active = null) {
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      controller,
      ready: Promise.resolve({ active }),
    },
    configurable: true,
    writable: true,
  });
}

// Helper to remove serviceWorker entirely (for "not supported" tests)
function removeServiceWorker() {
  // Use a Proxy to make 'serviceWorker' in navigator return false
  // Actually, we need to make the `in` check fail. The simplest way:
  // redefine as undefined won't work because `in` still returns true.
  // Instead, we override the property to throw on access, but the `in` check
  // happens first in the source code. We need `!('serviceWorker' in navigator)`.
  // Since we can't easily delete a property from navigator in jsdom,
  // we use a different approach: mock the `in` check by using a getter that
  // makes the property appear absent.
  // Actually, the simplest approach: just don't call setupServiceWorker and
  // instead delete the own property. In jsdom, navigator.serviceWorker is
  // not an own property, so we can shadow it.
  // Let's try: delete the property we set in beforeEach
  delete navigator.serviceWorker;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('wb store — initWorkbox', () => {
  it('warns and sets swReady when serviceWorker is not supported', async () => {
    removeServiceWorker();
    const { initWorkbox, swReady } = await importWb();

    await initWorkbox();

    expect(console.warn).toHaveBeenCalledWith('Service Worker not supported - running without offline features');
    expect(swReady.value).toBe(true);
  });

  it('registers the service worker and sets wb signal', async () => {
    const { initWorkbox, wb } = await importWb();

    await initWorkbox();

    expect(wbState.instances).toHaveLength(1);
    expect(wb.value).not.toBeNull();
  });

  it('sets swReady when registration fails', async () => {
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn(),
      register: vi.fn().mockRejectedValue(new Error('registration failed')),
      messageSkipWaiting: vi.fn(),
    });

    const { initWorkbox, swReady, wb } = await importWb();

    await initWorkbox();

    expect(console.warn).toHaveBeenCalledWith('Service Worker registration failed:', expect.any(Error));
    expect(swReady.value).toBe(true);
    expect(wb.value).toBeNull();
  });

  it('memoizes initWorkbox (only initializes once)', async () => {
    const { initWorkbox } = await importWb();

    await initWorkbox();
    await initWorkbox();

    expect(wbState.instances).toHaveLength(1);
  });

  it('sets reachable SW from navigator.serviceWorker.controller after registration', async () => {
    const fakeController = { name: 'controller' };
    setupServiceWorker(fakeController, fakeController);

    const { initWorkbox, swReady } = await importWb();

    await initWorkbox();

    expect(swReady.value).toBe(true);
  });

  it('handles installed event (first install)', async () => {
    let installedHandler;
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'installed') installedHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: vi.fn(),
    });

    const { initWorkbox } = await importWb();
    await initWorkbox();

    installedHandler({ isUpdate: false });
    expect(console.log).toHaveBeenCalledWith('Service Worker installed for the first time');
  });

  it('handles installed event (update)', async () => {
    let installedHandler;
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'installed') installedHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: vi.fn(),
    });

    const { initWorkbox } = await importWb();
    await initWorkbox();

    installedHandler({ isUpdate: true });
    expect(console.log).toHaveBeenCalledWith('Service Worker newly installed');
  });

  it('handles activated event (first activation)', async () => {
    let activatedHandler;
    const fakeSW = { name: 'activated-sw' };
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'activated') activatedHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: vi.fn(),
    });

    const { initWorkbox, swReady } = await importWb();
    await initWorkbox();

    activatedHandler({ isUpdate: false, sw: fakeSW });
    expect(console.log).toHaveBeenCalledWith('Service Worker activated for the first time');
    expect(swReady.value).toBe(true);
  });

  it('handles activated event (update)', async () => {
    let activatedHandler;
    const fakeSW = { name: 'activated-sw' };
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'activated') activatedHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: vi.fn(),
    });

    const { initWorkbox } = await importWb();
    await initWorkbox();

    activatedHandler({ isUpdate: true, sw: fakeSW });
    expect(console.log).toHaveBeenCalledWith('Service Worker newly activated');
  });

  it('handles waiting event — user accepts update', async () => {
    let waitingHandler;
    const messageSkipWaitingMock = vi.fn();
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'waiting') waitingHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: messageSkipWaitingMock,
    });
    confirmMock.mockResolvedValue(true);

    const { initWorkbox } = await importWb();
    await initWorkbox();

    await waitingHandler({});
    expect(confirmMock).toHaveBeenCalledWith('A new version of the app is available. Reload now to update?', {
      confirmText: 'Reload',
      cancelText: 'Later',
    });
    expect(messageSkipWaitingMock).toHaveBeenCalled();
  });

  it('handles waiting event — user declines update', async () => {
    let waitingHandler;
    const messageSkipWaitingMock = vi.fn();
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'waiting') waitingHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: messageSkipWaitingMock,
    });
    confirmMock.mockResolvedValue(false);

    const { initWorkbox } = await importWb();
    await initWorkbox();

    await waitingHandler({});
    expect(messageSkipWaitingMock).not.toHaveBeenCalled();
  });

  it('handles controlling event — increments swControllerVersion', async () => {
    let controllingHandler;
    const fakeSW = { name: 'controlling-sw' };
    wbState.workboxImpl = () => ({
      addEventListener: vi.fn((event, handler) => {
        if (event === 'controlling') controllingHandler = handler;
      }),
      register: vi.fn().mockResolvedValue({}),
      messageSkipWaiting: vi.fn(),
    });

    const { initWorkbox, swControllerVersion, swReady } = await importWb();
    await initWorkbox();

    expect(swControllerVersion.value).toBe(0);
    controllingHandler({ sw: fakeSW });
    expect(console.log).toHaveBeenCalledWith('Service Worker now controls the page');
    expect(swControllerVersion.value).toBe(1);
    expect(swReady.value).toBe(true);
  });
});

describe('wb store — messageSW', () => {
  it('throws when no reachable SW after init', async () => {
    // serviceWorker exists but controller and active are null
    // waitForReachableSW polls for 60s — use fake timers to skip
    vi.useFakeTimers();
    try {
      const { messageSW } = await importWb();

      const promise = messageSW({ type: 'test' });
      // Attach rejection handler early to avoid unhandled rejection
      const assertion = expect(promise).rejects.toThrow('Offline features unavailable on this browser');
      // Advance past the 60s reachable timeout
      await vi.advanceTimersByTimeAsync(61000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends message via postMessageToSW when SW is reachable', async () => {
    const fakeSW = { name: 'fake-sw' };
    setupServiceWorker(fakeSW, fakeSW);
    wbState.messageSWMock.mockResolvedValue({ type: 'response', data: { ok: true } });

    const { messageSW } = await importWb();

    const response = await messageSW({ type: 'testMessage' });

    expect(wbState.messageSWMock).toHaveBeenCalledWith(fakeSW, { type: 'testMessage' });
    expect(response).toEqual({ type: 'response', data: { ok: true } });
  });
});

describe('wb store — swApi wrappers', () => {
  it('each swApi method sends the correct message type', async () => {
    const fakeSW = { name: 'fake-sw' };
    setupServiceWorker(fakeSW, fakeSW);
    wbState.messageSWMock.mockResolvedValue({ data: {} });

    const { swApi } = await importWb();

    await swApi.enableVideoCaching();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'enableVideoCaching' });

    await swApi.disableVideoCaching();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'disableVideoCaching' });

    await swApi.setVideoSession(1, 'sess-1');
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'setVideoSession', payload: { id: 1, session: 'sess-1' } });

    await swApi.addVideoToOfflineCache(5, 'My Video');
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'addVideoToOfflineCache', payload: { id: 5, title: 'My Video' } });

    await swApi.removeVideoFromOfflineCache(5);
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'removeVideoFromOfflineCache', payload: { id: 5 } });

    await swApi.getAllCachedVideos();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'getAllCachedVideos' });

    await swApi.getAutoCachedVideos();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'getAutoCachedVideos' });

    await swApi.getStorageInfo();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'getStorageInfo' });

    await swApi.clearCachedVideos();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'clearCachedVideos' });

    await swApi.clearDownloadedVideos();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'clearDownloadedVideos' });

    await swApi.replayBookmarks();
    expect(wbState.messageSWMock).toHaveBeenLastCalledWith(fakeSW, { type: 'replayBookmarks' });
  });
});

describe('wb store — signals', () => {
  it('exports wb, swReady and swControllerVersion signals with initial values', async () => {
    const { wb, swReady, swControllerVersion } = await importWb();

    expect(wb.value).toBeNull();
    expect(swReady.value).toBe(false);
    expect(swControllerVersion.value).toBe(0);
  });
});
