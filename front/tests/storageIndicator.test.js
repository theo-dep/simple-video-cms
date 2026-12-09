import { render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageIndicator } from '../component/StorageIndicator.js';
import { cache } from '../store/cache.js';
import { swReady, swApi } from '../store/wb.js';

describe('StorageIndicator', () => {
  beforeEach(() => {
    swReady.value = false;
    cache.storageInfo.value = null;
  });

  it('re-renders when storageInfo changes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    swReady.value = false;
    cache.storageInfo.value = { quota: 1000, usage: 100, available: 900, percentageUsed: 10 };

    render(h(StorageIndicator));
    expect(screen.getByText('100 bytes')).toBeInTheDocument();

    cache.storageInfo.value = { quota: 1000, usage: 500, available: 500, percentageUsed: 50 };

    await waitFor(() => expect(screen.getByText('500 bytes')).toBeInTheDocument());
  });

  it('refreshes the storage info once the service worker is ready', async () => {
    const getStorageInfo = vi.spyOn(swApi, 'getStorageInfo').mockResolvedValue({
      data: { storageInfo: { quota: 1000, usage: 10, available: 990, percentageUsed: 1 } },
    });
    swReady.value = true;

    render(h(StorageIndicator));

    await waitFor(() => expect(getStorageInfo).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('10 bytes')).toBeInTheDocument());
    getStorageInfo.mockRestore();
  });

  it('shows a loading placeholder while the storage info is missing', () => {
    render(h(StorageIndicator));

    expect(screen.getByTitle('Loading storage info...')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows the used space without a progress bar when the quota is unknown', () => {
    cache.storageInfo.value = { quota: null, usage: 2048, available: null, percentageUsed: null };

    render(h(StorageIndicator));

    expect(screen.getByTitle('2 KB used, quota unknown on this browser')).toBeInTheDocument();
    expect(screen.getByText('2 KB')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
