import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  logs: vi.fn(),
  logsPath: vi.fn(() => '/api/logs'),
}));

vi.mock('../api.js', () => ({
  api: apiMocks,
}));

// Spy on the console before console.js is imported: the module binds these
// references as its "original" console and must keep forwarding to them.
const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

// Capture the service worker message listener before console.js is imported
const swListeners = vi.hoisted(() => ({ message: null }));
Object.defineProperty(navigator, 'serviceWorker', {
  configurable: true,
  value: {
    addEventListener: (type, listener) => {
      if (type === 'message') swListeners.message = listener;
    },
  },
});

await import('../console.js');

// Keep direct references to the overrides: the test runner may re-wrap console later.
const consoleForward = {
  log: console.log,
  error: console.error,
  warn: console.warn,
  info: console.info,
};

const FLUSH_INTERVAL_MS = 3000;
const MAX_BATCH_SIZE = 25;
const MAX_QUEUE_SIZE = 200;

async function flushQueue() {
  await vi.advanceTimersByTimeAsync(FLUSH_INTERVAL_MS);
  await vi.advanceTimersByTimeAsync(0);
}

function lastBatch() {
  return apiMocks.logs.mock.calls[apiMocks.logs.mock.calls.length - 1][0];
}

describe('console forward', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    // drain whatever the previous test left in the queue
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    apiMocks.logs.mockReset();
    apiMocks.logs.mockResolvedValue({ status: 204 });
    apiMocks.logsPath.mockClear();
    logSpy.mockClear();
    errorSpy.mockClear();
    warnSpy.mockClear();
    infoSpy.mockClear();
  });

  afterEach(() => {
    delete navigator.sendBeacon;
    delete document.visibilityState;
    vi.useRealTimers();
  });

  it('forwards to the original console and sends the log after the flush interval', async () => {
    consoleForward.log('hello', 'world');

    expect(logSpy).toHaveBeenCalledWith('hello', 'world');
    expect(apiMocks.logs).not.toHaveBeenCalled();

    await flushQueue();

    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
    const entry = lastBatch()[0];
    expect(entry.level).toBe('log');
    expect(entry.message).toBe('hello world');
    expect(entry.host).toBe('localhost');
    expect(entry.path).toBe('/');
    expect(entry.userAgent).toContain('jsdom');
    expect(typeof entry.timestamp).toBe('string');
    // no caller info for non-error levels
    expect(entry.function).toBeUndefined();
    expect(entry.file).toBeUndefined();
    expect(entry.line).toBeUndefined();
  });

  it('covers warn and info levels too', async () => {
    consoleForward.warn('careful');
    consoleForward.info('fyi');

    expect(warnSpy).toHaveBeenCalledWith('careful');
    expect(infoSpy).toHaveBeenCalledWith('fyi');

    await flushQueue();

    expect(lastBatch().map((e) => e.level)).toEqual(['warn', 'info']);
  });

  it('serializes numbers, objects, errors and circular objects', async () => {
    const circular = {};
    circular.self = circular;

    consoleForward.log(1, { a: 2 }, new Error('boom'), circular, null, undefined);

    await flushQueue();

    const message = lastBatch()[0].message;
    expect(message.startsWith('1 {"a":2} Error: boom\n')).toBe(true);
    expect(message.endsWith('[object Object] null undefined')).toBe(true);
  });

  it('includes the caller info for error logs', async () => {
    function triggerError() {
      consoleForward.error('something failed');
    }
    triggerError();

    expect(errorSpy).toHaveBeenCalledWith('something failed');

    await flushQueue();

    const entry = lastBatch()[0];
    expect(entry.level).toBe('error');
    expect(entry.message).toBe('something failed');
    expect(entry.file).toContain('console.test.js');
    expect(entry.line).toBeGreaterThan(0);
  });

  it('falls back to file and line when the error caller is anonymous', async () => {
    [1].forEach(() => consoleForward.error('from anonymous'));

    await flushQueue();

    const entry = lastBatch()[0];
    expect(entry.level).toBe('error');
    expect(entry.message).toBe('from anonymous');
    // anonymous caller: no function name, only file and line
    expect(entry.function).toBeUndefined();
    expect(entry.file).toContain('console.test.js');
    expect(entry.line).toBeGreaterThan(0);
  });

  it('flushes immediately when the batch reaches 25 entries', () => {
    for (let i = 0; i < MAX_BATCH_SIZE; i++) consoleForward.log('batch', i);

    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
    expect(lastBatch()).toHaveLength(MAX_BATCH_SIZE);
    expect(lastBatch()[0].message).toBe('batch 0');
  });

  it('clears the flush timer when a batch flushes by size', async () => {
    consoleForward.log('only');
    for (let i = 0; i < MAX_BATCH_SIZE - 1; i++) consoleForward.log('more', i);

    expect(apiMocks.logs).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10000);
    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
  });

  it('does not flush when the queue is empty', async () => {
    await vi.advanceTimersByTimeAsync(10000);

    expect(apiMocks.logs).not.toHaveBeenCalled();
  });

  it('keeps at most 200 queued logs when sending keeps failing', async () => {
    let resolveFirst;
    apiMocks.logs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );

    for (let i = 0; i < MAX_BATCH_SIZE; i++) consoleForward.log('first', i); // flush in flight
    for (let i = 0; i < MAX_QUEUE_SIZE + 5; i++) consoleForward.log('overflow', i); // queue caps at 200

    resolveFirst({ status: 204 });
    await flushQueue();

    expect(apiMocks.logs).toHaveBeenCalledTimes(2);
    const batch = lastBatch();
    expect(batch).toHaveLength(MAX_QUEUE_SIZE);
    expect(batch[0].message).toBe('overflow 5');
    expect(batch[MAX_QUEUE_SIZE - 1].message).toBe('overflow 204');
  });

  it('re-queues the batch when sending fails and retries later', async () => {
    const networkError = new Error('network down');
    apiMocks.logs.mockRejectedValueOnce(networkError);

    consoleForward.log('will fail');
    await flushQueue();

    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('Failed to send log batch to server:', networkError);

    consoleForward.log('retry');
    await flushQueue();

    expect(apiMocks.logs).toHaveBeenCalledTimes(2);
    expect(lastBatch().map((e) => e.message)).toEqual(['will fail', 'retry']);
  });

  it('sends the batch with sendBeacon on pagehide', async () => {
    const sendBeaconMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: sendBeaconMock });

    consoleForward.log('bye');
    window.dispatchEvent(new Event('pagehide'));

    expect(apiMocks.logs).not.toHaveBeenCalled();
    expect(sendBeaconMock).toHaveBeenCalledTimes(1);
    const [url, blob] = sendBeaconMock.mock.calls[0];
    expect(url).toBe('/api/logs');
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('application/json');
    const sent = JSON.parse(await blob.text());
    expect(sent).toHaveLength(1);
    expect(sent[0].message).toBe('bye');

    // the queue is empty: nothing left to send later
    await vi.advanceTimersByTimeAsync(10000);
    expect(apiMocks.logs).not.toHaveBeenCalled();
  });

  it('reports when sendBeacon refuses the batch', async () => {
    const sendBeaconMock = vi.fn().mockReturnValue(false);
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: sendBeaconMock });

    consoleForward.log('lost');
    window.dispatchEvent(new Event('pagehide'));

    expect(errorSpy).toHaveBeenCalledWith('Failed to send log batch via sendBeacon');
    await vi.advanceTimersByTimeAsync(10000);
    expect(apiMocks.logs).not.toHaveBeenCalled();
  });

  it('flushes on visibilitychange when the page becomes hidden', async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });

    consoleForward.log('hidden log');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
    expect(lastBatch()[0].message).toBe('hidden log');

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    consoleForward.log('visible log');
    document.dispatchEvent(new Event('visibilitychange'));

    // no flush when the page becomes visible again
    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
    await flushQueue();
    expect(apiMocks.logs).toHaveBeenCalledTimes(2);
    expect(lastBatch()[0].message).toBe('visible log');
  });

  it('captures window.onerror with and without an error object', async () => {
    const result = window.onerror('boom', 'https://example.com/app.js', 10, 5, new Error('kaboom'));
    expect(result).toBe(true);
    window.onerror('plain message', 'app.js', 1, 2, null);

    await flushQueue();

    const batch = lastBatch();
    expect(batch[0].level).toBe('error');
    expect(batch[0].message).toContain('Uncaught error: Error: kaboom');
    expect(batch[0].message).toContain('at https://example.com/app.js:10:5');
    expect(batch[1].message).toBe('Uncaught error: plain message at app.js:1:2');
  });

  it('captures unhandled rejections', async () => {
    const withError = new Event('unhandledrejection');
    withError.reason = new Error('nope');
    window.dispatchEvent(withError);
    const withString = new Event('unhandledrejection');
    withString.reason = 'oops';
    window.dispatchEvent(withString);

    await flushQueue();

    const batch = lastBatch();
    expect(batch[0].level).toBe('error');
    expect(batch[0].message).toContain('Unhandled rejection: Error: nope');
    expect(batch[1].message).toBe('Unhandled rejection: oops');
  });

  it('captures resource load errors but not window error events', async () => {
    const img = document.createElement('img');
    img.src = '/missing.png';
    document.body.appendChild(img);
    img.dispatchEvent(new Event('error'));
    window.dispatchEvent(new Event('error'));

    await flushQueue();

    expect(apiMocks.logs).toHaveBeenCalledTimes(1);
    const message = lastBatch()[0].message;
    expect(message).toContain('Resource failed to load:');
    expect(message).toContain('/missing.png');
    img.remove();
  });

  it('forwards service worker logs to the original console and the queue', async () => {
    // the service worker always sends its message as an array (sw.js log(level, ...message))
    swListeners.message({ data: { type: 'SW_LOG', level: 'warn', message: ['a', 1] } });

    expect(warnSpy).toHaveBeenCalledWith('[SW]', 'a', 1);

    await flushQueue();

    expect(lastBatch()[0]).toMatchObject({ level: 'warn', message: '[SW] a 1' });
  });

  it('queues service worker logs sent as a plain string', async () => {
    swListeners.message({ data: { type: 'SW_LOG', level: 'log', message: 'hello' } });

    await flushQueue();

    expect(lastBatch()[0]).toMatchObject({ level: 'log', message: '[SW] hello' });
  });

  it('ignores service worker messages of other types', async () => {
    swListeners.message({ data: { type: 'OTHER' } });
    swListeners.message({ data: null });
    swListeners.message({});

    await flushQueue();

    expect(apiMocks.logs).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
