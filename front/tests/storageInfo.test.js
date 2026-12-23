import { describe, expect, it, vi } from 'vitest';

import { hasInsufficientStorage, readStorageInfo } from '../utils/storageInfo.js';

describe('storage info', () => {
  it('returns null quota fields when the estimate method is unavailable', async () => {
    const getUsage = vi.fn().mockResolvedValue(2048);

    await expect(readStorageInfo({}, getUsage)).resolves.toEqual({
      quota: null,
      usage: 2048,
      available: null,
      percentageUsed: null,
    });
    expect(getUsage).toHaveBeenCalledTimes(1);
  });

  it('returns null quota fields when storage itself is unavailable', async () => {
    await expect(readStorageInfo(undefined, async () => 1024)).resolves.toEqual({
      quota: null,
      usage: 1024,
      available: null,
      percentageUsed: null,
    });
  });

  it('computes quota fields when an estimate is available', async () => {
    const storage = { estimate: vi.fn().mockResolvedValue({ quota: 10000 }) };

    await expect(readStorageInfo(storage, async () => 2500)).resolves.toEqual({
      quota: 10000,
      usage: 2500,
      available: 7500,
      percentageUsed: 25,
    });
    expect(storage.estimate).toHaveBeenCalledTimes(1);
  });

  it('propagates estimate rejections', async () => {
    const error = new Error('Permission denied');
    const storage = { estimate: () => Promise.reject(error) };

    await expect(readStorageInfo(storage, vi.fn())).rejects.toBe(error);
  });

  it('checks insufficient storage only when the available quota is known', () => {
    expect(hasInsufficientStorage({ available: null }, 100)).toBe(false);
    expect(hasInsufficientStorage({ available: 109 }, 100)).toBe(true);
    expect(hasInsufficientStorage({ available: 111 }, 100)).toBe(false);
  });
});
