import { waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const refreshMock = vi.fn();

vi.mock('../api.js', () => ({
  api: {
    refresh: (...args) => refreshMock(...args),
  },
}));

vi.mock('../store/offline.js', () => ({
  apiOffline: { value: false },
}));

import { firstRefreshed, refreshRequested, refreshed, user } from '../store/auth.js';
import { apiOffline } from '../store/offline.js';
import { previousRoute } from '../store/redirect.js';

describe('auth store', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    user.id.value = null;
    user.name.value = '';
    user.isLogged.value = false;
    user.isAdmin.value = false;
    user.videos.value = [];
    previousRoute.value = '';
    apiOffline.value = false;
    refreshRequested.value = false;
    firstRefreshed.value = false;
    refreshed.value = false;
  });

  it('updates user state after refresh success', async () => {
    refreshMock.mockResolvedValue({
      json: {
        id: 7,
        name: 'alice',
        isAdmin: true,
        videos: [{ id: 1, title: 'Demo' }],
      },
    });

    refreshRequested.value = true;

    await waitFor(() => {
      expect(user.id.value).toBe(7);
      expect(user.name.value).toBe('alice');
      expect(user.isLogged.value).toBe(true);
      expect(user.isAdmin.value).toBe(true);
      expect(user.videos.value).toEqual([{ id: 1, title: 'Demo' }]);
    });
  });

  it('resets state when refresh fails', async () => {
    user.id.value = 7;
    user.name.value = 'alice';
    user.isLogged.value = true;
    user.isAdmin.value = true;
    user.videos.value = [{ id: 1, title: 'Demo' }];

    refreshMock.mockRejectedValue(new Error('network'));

    refreshRequested.value = true;

    await waitFor(() => {
      expect(user.id.value).toBeNull();
      expect(user.name.value).toBe('');
      expect(user.isLogged.value).toBe(false);
      expect(user.isAdmin.value).toBe(false);
      expect(user.videos.value).toEqual([]);
    });
  });

  it('handles null json in refresh response', async () => {
    refreshMock.mockResolvedValue({ json: null });

    refreshRequested.value = true;

    await waitFor(() => {
      expect(user.id.value).toBeNull();
      expect(user.name.value).toBe('');
      expect(user.isLogged.value).toBe(false);
      expect(user.isAdmin.value).toBe(false);
      expect(user.videos.value).toEqual([]);
    });
  });

  it('sets refreshed and firstRefreshed flags after refresh completes', async () => {
    refreshMock.mockResolvedValue({
      json: { id: 1, name: 'alice', isAdmin: false, videos: [] },
    });

    refreshRequested.value = true;

    await waitFor(() => {
      expect(refreshed.value).toBe(true);
      expect(firstRefreshed.value).toBe(true);
      expect(refreshRequested.value).toBe(false);
    });
  });

  it('sets firstRefreshed and skips refresh when offline', async () => {
    apiOffline.value = true;

    refreshRequested.value = true;

    await waitFor(() => {
      expect(firstRefreshed.value).toBe(true);
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('keeps redirect signal writable for post-login flow', () => {
    previousRoute.value = '/video/15';
    expect(previousRoute.value).toBe('/video/15');

    previousRoute.value = '';
    expect(previousRoute.value).toBe('');
  });
});
