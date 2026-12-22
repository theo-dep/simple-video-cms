import { describe, expect, it, vi } from 'vitest';
import { createSessionLoaderClass, withSession } from '../videojs/hls-session-loader.js';

function createFakeDefaultLoader() {
  const instances = [];
  class FakeLoader {
    constructor(config) {
      this.config = config;
      this.stats = { loading: {}, retry: 0 };
      this.context = null;
      this.loaded = [];
      this.aborted = false;
      this.destroyed = false;
      instances.push(this);
    }
    load(context, config, callbacks) {
      this.context = context;
      this.loaded.push({ context, config, callbacks });
    }
    abort() {
      this.aborted = true;
    }
    destroy() {
      this.destroyed = true;
    }
    getCacheAge() {
      return null;
    }
    getResponseHeader() {
      return null;
    }
  }
  return { FakeLoader, instances };
}

function createState(overrides = {}) {
  return { session: 'sess-1', isSeeking: false, pendingLoader: null, ...overrides };
}

function createCallbacks() {
  return { onSuccess: vi.fn(), onError: vi.fn(), onTimeout: vi.fn(), onAbort: vi.fn() };
}

function segmentContext(url = '/api/video/1/0_001.ts?session=stale') {
  return { url, responseType: 'arraybuffer', type: 'media-fragment' };
}

describe('withSession', () => {
  it('replaces an existing session param', () => {
    const url = new URL(withSession('/api/video/1/0_001.ts?session=old', 'new'));
    expect(url.searchParams.get('session')).toBe('new');
  });

  it('adds the session param when missing', () => {
    const url = new URL(withSession('/api/video/1/0_001.ts', 'sess-1'));
    expect(url.searchParams.get('session')).toBe('sess-1');
  });
});

describe('createSessionLoaderClass', () => {
  it('attaches the current session to segment requests', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState();
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load(segmentContext(), {}, createCallbacks());

    expect(instances[0].loaded).toHaveLength(1);
    const url = new URL(instances[0].loaded[0].context.url);
    expect(url.pathname).toBe('/api/video/1/0_001.ts');
    expect(url.searchParams.get('session')).toBe('sess-1');
  });

  it('leaves the URL untouched when there is no session', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState({ session: null });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load(segmentContext('/api/video/1/0_001.ts'), {}, createCallbacks());

    expect(instances[0].loaded[0].context.url).toBe('/api/video/1/0_001.ts');
  });

  it('does not touch non-segment requests (playlists)', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState();
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load({ url: '/api/video/1/playlist?session=abc', responseType: 'text', type: 'level' }, {}, createCallbacks());

    expect(instances[0].loaded[0].context.url).toBe('/api/video/1/playlist?session=abc');
  });

  it('passes non-segment requests through while seeking', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState({ isSeeking: true });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load({ url: '/api/video/1/playlist?session=abc', responseType: 'text', type: 'level' }, {}, createCallbacks());

    expect(instances[0].loaded).toHaveLength(1);
    expect(state.pendingLoader).toBeNull();
  });

  it('defers segment loads while seeking and releases them', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState({ isSeeking: true });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});
    const callbacks = createCallbacks();

    loader.load(segmentContext(), { timeout: 1 }, callbacks);

    expect(instances[0].loaded).toHaveLength(0);
    expect(state.pendingLoader).toBe(loader);

    state.isSeeking = false;
    loader.release();

    expect(instances[0].loaded).toHaveLength(1);
    expect(instances[0].loaded[0].callbacks).toBe(callbacks);
    expect(state.pendingLoader).toBeNull();
    // the session is attached when the load is released too
    expect(new URL(instances[0].loaded[0].context.url).searchParams.get('session')).toBe('sess-1');
  });

  it('uses the latest session when releasing a deferred load', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState({ isSeeking: true });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load(segmentContext(), {}, createCallbacks());
    state.session = 'sess-2';
    state.isSeeking = false;
    loader.release();

    expect(instances[0].loaded).toHaveLength(1);
    expect(new URL(instances[0].loaded[0].context.url).searchParams.get('session')).toBe('sess-2');
  });

  it('notifies the owner when a segment load is deferred', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const onDeferredLoad = vi.fn();
    const state = createState({ isSeeking: true, onDeferredLoad });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load(segmentContext(), {}, createCallbacks());

    expect(instances[0].loaded).toHaveLength(0);
    expect(state.pendingLoader).toBe(loader);
    expect(onDeferredLoad).toHaveBeenCalledTimes(1);
  });

  it('aborts a deferred load through onAbort instead of the inner loader', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState({ isSeeking: true });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});
    const callbacks = createCallbacks();

    loader.load(segmentContext(), {}, callbacks);
    loader.abort();

    expect(callbacks.onAbort).toHaveBeenCalledTimes(1);
    expect(instances[0].aborted).toBe(false);
    expect(instances[0].loaded).toHaveLength(0);
    expect(state.pendingLoader).toBeNull();
  });

  it('delegates abort to the inner loader once the load started', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState();
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    loader.load(segmentContext(), {}, createCallbacks());
    loader.abort();

    expect(instances[0].aborted).toBe(true);
  });

  it('drops the deferred load on destroy', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState({ isSeeking: true });
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});
    const callbacks = createCallbacks();

    loader.load(segmentContext(), {}, callbacks);
    loader.destroy();

    expect(callbacks.onAbort).toHaveBeenCalledTimes(1);
    expect(instances[0].destroyed).toBe(true);
    expect(state.pendingLoader).toBeNull();
  });

  it('exposes the inner loader stats and context', () => {
    const { FakeLoader, instances } = createFakeDefaultLoader();
    const state = createState();
    const SessionLoader = createSessionLoaderClass(state, FakeLoader);
    const loader = new SessionLoader({});

    expect(loader.stats).toBe(instances[0].stats);
    loader.load(segmentContext(), {}, createCallbacks());
    expect(loader.context).toBe(instances[0].context);
  });
});
