import { describe, expect, it, vi, beforeEach } from 'vitest';

import {
  isVideoCached,
  enableVideoCaching,
  disableVideoCaching,
  refreshCachedVideos,
  refreshStorageInfo,
  clearCachedVideos,
  clearDownloadedVideos,
  addVideoToOfflineCache,
  removeVideoFromOfflineCache,
  cache,
} from '../store/cache.js';

vi.mock('../store/wb.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    swApi: {
      clearCachedVideos: vi.fn(),
      clearDownloadedVideos: vi.fn(),
      addVideoToOfflineCache: vi.fn(),
      removeVideoFromOfflineCache: vi.fn(),
      getAllCachedVideos: vi.fn(),
      getAutoCachedVideos: vi.fn(),
      getStorageInfo: vi.fn(),
      enableVideoCaching: vi.fn(),
      disableVideoCaching: vi.fn(),
    },
  };
});

import { swApi } from '../store/wb.js';

const storageInfo = { quota: 1000, usage: 500, available: 500, percentageUsed: 50 };
const storageInfoResponse = { type: 'getStorageInfoResponse', data: { storageInfo } };

beforeEach(() => {
  cache.storageInfo.value = null;
  cache.videos.value = [];
  cache.autoVideos.value = [];
  Object.values(swApi).forEach((mock) => mock.mockReset());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('clear cache flows', () => {
  it('refreshes videos and storage info after clearing cached videos', async () => {
    swApi.clearCachedVideos.mockResolvedValueOnce({ type: 'clearCachedVideosResponse', data: { success: true } });
    swApi.getAllCachedVideos.mockResolvedValueOnce({ type: 'getAllCachedVideosResponse', data: { videos: [] } });
    swApi.getAutoCachedVideos.mockResolvedValueOnce({ type: 'getAutoCachedVideosResponse', data: { videos: [] } });
    swApi.getStorageInfo.mockResolvedValueOnce(storageInfoResponse);

    await clearCachedVideos();

    expect(swApi.clearCachedVideos).toHaveBeenCalledTimes(1);
    expect(swApi.getAllCachedVideos).toHaveBeenCalledTimes(1);
    expect(swApi.getAutoCachedVideos).toHaveBeenCalledTimes(1);
    expect(swApi.getStorageInfo).toHaveBeenCalledTimes(1);
    expect(cache.storageInfo.value).toEqual(storageInfo);
  });

  it('throws and does not refresh when the clear fails', async () => {
    swApi.clearDownloadedVideos.mockResolvedValueOnce({ type: 'clearDownloadedVideosResponse', data: { success: false, error: 'boom' } });

    await expect(clearDownloadedVideos()).rejects.toThrow('boom');
    expect(cache.storageInfo.value).toBe(null);
  });

  it('refreshes storage info after clearing downloaded videos', async () => {
    swApi.clearDownloadedVideos.mockResolvedValueOnce({ type: 'clearDownloadedVideosResponse', data: { success: true } });
    swApi.getAllCachedVideos.mockResolvedValueOnce({ type: 'getAllCachedVideosResponse', data: { videos: [] } });
    swApi.getAutoCachedVideos.mockResolvedValueOnce({ type: 'getAutoCachedVideosResponse', data: { videos: [] } });
    swApi.getStorageInfo.mockResolvedValueOnce(storageInfoResponse);

    await clearDownloadedVideos();

    expect(swApi.clearDownloadedVideos).toHaveBeenCalledTimes(1);
    expect(cache.storageInfo.value).toEqual(storageInfo);
  });

  it('refreshes storage info after adding a video to the cache', async () => {
    swApi.addVideoToOfflineCache.mockResolvedValueOnce({ type: 'addToOfflineCacheResponse', data: { success: true, id: 42 } });
    swApi.getAllCachedVideos.mockResolvedValueOnce({ type: 'getAllCachedVideosResponse', data: { videos: [] } });
    swApi.getAutoCachedVideos.mockResolvedValueOnce({ type: 'getAutoCachedVideosResponse', data: { videos: [] } });
    swApi.getStorageInfo.mockResolvedValueOnce(storageInfoResponse);

    await addVideoToOfflineCache(42, 'My video');

    expect(swApi.addVideoToOfflineCache).toHaveBeenCalledWith(42, 'My video');
    expect(swApi.getStorageInfo).toHaveBeenCalledTimes(1);
    expect(cache.storageInfo.value).toEqual(storageInfo);
  });

  it('refreshes storage info after removing a video from the cache', async () => {
    swApi.removeVideoFromOfflineCache.mockResolvedValueOnce({ type: 'removeFromOfflineCacheResponse', data: { success: true, id: 42 } });
    swApi.getAllCachedVideos.mockResolvedValueOnce({ type: 'getAllCachedVideosResponse', data: { videos: [] } });
    swApi.getAutoCachedVideos.mockResolvedValueOnce({ type: 'getAutoCachedVideosResponse', data: { videos: [] } });
    swApi.getStorageInfo.mockResolvedValueOnce(storageInfoResponse);

    await removeVideoFromOfflineCache(42);

    expect(swApi.removeVideoFromOfflineCache).toHaveBeenCalledWith(42);
    expect(swApi.getStorageInfo).toHaveBeenCalledTimes(1);
    expect(cache.storageInfo.value).toEqual(storageInfo);
  });
});

describe('isVideoCached', () => {
  it('returns true when the video is in the cached list', () => {
    cache.videos.value = [{ id: 1 }, { id: 2 }];
    expect(isVideoCached(1)).toBe(true);
    expect(isVideoCached(2)).toBe(true);
  });

  it('returns false when the video is not cached', () => {
    cache.videos.value = [{ id: 1 }];
    expect(isVideoCached(99)).toBe(false);
  });

  it('returns false when no videos are cached', () => {
    cache.videos.value = [];
    expect(isVideoCached(1)).toBe(false);
  });
});

describe('enableVideoCaching / disableVideoCaching', () => {
  it('delegates to swApi.enableVideoCaching', () => {
    enableVideoCaching();
    expect(swApi.enableVideoCaching).toHaveBeenCalledTimes(1);
  });

  it('delegates to swApi.disableVideoCaching', () => {
    disableVideoCaching();
    expect(swApi.disableVideoCaching).toHaveBeenCalledTimes(1);
  });
});

describe('refreshCachedVideos error handling', () => {
  it('logs error and keeps empty lists when swApi throws', async () => {
    swApi.getAllCachedVideos.mockRejectedValueOnce(new Error('SW unreachable'));
    swApi.getAutoCachedVideos.mockRejectedValueOnce(new Error('SW unreachable'));

    await refreshCachedVideos();

    expect(console.error).toHaveBeenCalledWith('Error refreshing cached videos:', expect.any(Error));
    expect(cache.videos.value).toEqual([]);
    expect(cache.autoVideos.value).toEqual([]);
  });

  it('handles missing data in responses', async () => {
    swApi.getAllCachedVideos.mockResolvedValueOnce({ type: 'getAllCachedVideosResponse', data: null });
    swApi.getAutoCachedVideos.mockResolvedValueOnce({ type: 'getAutoCachedVideosResponse' });

    await refreshCachedVideos();

    expect(cache.videos.value).toEqual([]);
    expect(cache.autoVideos.value).toEqual([]);
  });
});

describe('refreshStorageInfo', () => {
  it('updates storageInfo when response has data', async () => {
    swApi.getStorageInfo.mockResolvedValueOnce(storageInfoResponse);

    await refreshStorageInfo();

    expect(cache.storageInfo.value).toEqual(storageInfo);
  });

  it('does not update storageInfo when response has no storageInfo', async () => {
    swApi.getStorageInfo.mockResolvedValueOnce({ type: 'getStorageInfoResponse', data: {} });

    await refreshStorageInfo();

    expect(cache.storageInfo.value).toBe(null);
  });

  it('logs error when swApi throws', async () => {
    swApi.getStorageInfo.mockRejectedValueOnce(new Error('SW error'));

    await refreshStorageInfo();

    expect(console.error).toHaveBeenCalledWith('Error refreshing storage info:', expect.any(Error));
    expect(cache.storageInfo.value).toBe(null);
  });
});

describe('addVideoToOfflineCache error handling', () => {
  it('throws when response success is false', async () => {
    swApi.addVideoToOfflineCache.mockResolvedValueOnce({ type: 'addToOfflineCacheResponse', data: { success: false, error: 'quota exceeded' } });

    await expect(addVideoToOfflineCache(42, 'My video')).rejects.toThrow('quota exceeded');
    expect(console.error).toHaveBeenCalledWith('Error adding video to cache:', expect.any(Error));
  });

  it('throws default message when no error provided', async () => {
    swApi.addVideoToOfflineCache.mockResolvedValueOnce({ type: 'addToOfflineCacheResponse', data: { success: false } });

    await expect(addVideoToOfflineCache(42, 'My video')).rejects.toThrow('Failed to add video');
  });

  it('rethrows when swApi throws', async () => {
    swApi.addVideoToOfflineCache.mockRejectedValueOnce(new Error('SW unreachable'));

    await expect(addVideoToOfflineCache(42, 'My video')).rejects.toThrow('SW unreachable');
    expect(console.error).toHaveBeenCalledWith('Error adding video to cache:', expect.any(Error));
  });
});

describe('removeVideoFromOfflineCache error handling', () => {
  it('rethrows when swApi throws', async () => {
    swApi.removeVideoFromOfflineCache.mockRejectedValueOnce(new Error('SW unreachable'));

    await expect(removeVideoFromOfflineCache(42)).rejects.toThrow('SW unreachable');
    expect(console.error).toHaveBeenCalledWith('Error removing video from cache:', expect.any(Error));
  });
});

describe('clearCachedVideos error handling', () => {
  it('throws when response success is false', async () => {
    swApi.clearCachedVideos.mockResolvedValueOnce({ type: 'clearCachedVideosResponse', data: { success: false, error: 'disk full' } });

    await expect(clearCachedVideos()).rejects.toThrow('disk full');
    expect(console.error).toHaveBeenCalledWith('Error clearing video cache:', expect.any(Error));
  });

  it('throws default message when no error provided', async () => {
    swApi.clearCachedVideos.mockResolvedValueOnce({ type: 'clearCachedVideosResponse', data: { success: false } });

    await expect(clearCachedVideos()).rejects.toThrow('Failed to clear video cache');
  });

  it('rethrows when swApi throws', async () => {
    swApi.clearCachedVideos.mockRejectedValueOnce(new Error('SW unreachable'));

    await expect(clearCachedVideos()).rejects.toThrow('SW unreachable');
    expect(console.error).toHaveBeenCalledWith('Error clearing video cache:', expect.any(Error));
  });
});

describe('clearDownloadedVideos error handling', () => {
  it('throws default message when no error provided', async () => {
    swApi.clearDownloadedVideos.mockResolvedValueOnce({ type: 'clearDownloadedVideosResponse', data: { success: false } });

    await expect(clearDownloadedVideos()).rejects.toThrow('Failed to clear offline-video cache');
  });

  it('rethrows when swApi throws', async () => {
    swApi.clearDownloadedVideos.mockRejectedValueOnce(new Error('SW unreachable'));

    await expect(clearDownloadedVideos()).rejects.toThrow('SW unreachable');
    expect(console.error).toHaveBeenCalledWith('Error clearing offline-video cache:', expect.any(Error));
  });
});
