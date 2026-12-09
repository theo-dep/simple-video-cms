import { act, fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheMocks = vi.hoisted(() => ({
  clearCachedVideos: vi.fn(),
  clearDownloadedVideos: vi.fn(),
}));
const confirmMock = vi.hoisted(() => vi.fn());

vi.mock('../store/cache.js', () => ({
  clearCachedVideos: (...args) => cacheMocks.clearCachedVideos(...args),
  clearDownloadedVideos: (...args) => cacheMocks.clearDownloadedVideos(...args),
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../component/Icon.js', () => ({
  Icon: () => null,
}));

import { ClearCacheButton, ClearDownloadButton, ClearCacheButtons } from '../component/ClearCacheButtons.js';

describe('ClearCacheButton', () => {
  beforeEach(() => {
    cacheMocks.clearCachedVideos.mockReset().mockResolvedValue();
    cacheMocks.clearDownloadedVideos.mockReset().mockResolvedValue();
    confirmMock.mockReset();
  });

  it('clears the cached videos after confirmation', async () => {
    confirmMock.mockResolvedValue(true);

    render(h(ClearCacheButton, {}));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /clear cache/i }));
    });

    expect(confirmMock).toHaveBeenCalledWith('Clear all cached videos?');
    expect(cacheMocks.clearCachedVideos).toHaveBeenCalledTimes(1);
    expect(cacheMocks.clearDownloadedVideos).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is cancelled', async () => {
    confirmMock.mockResolvedValue(false);

    render(h(ClearCacheButton, {}));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /clear cache/i }));
    });

    expect(confirmMock).toHaveBeenCalledWith('Clear all cached videos?');
    expect(cacheMocks.clearCachedVideos).not.toHaveBeenCalled();
  });
});

describe('ClearDownloadButton', () => {
  beforeEach(() => {
    cacheMocks.clearCachedVideos.mockReset().mockResolvedValue();
    cacheMocks.clearDownloadedVideos.mockReset().mockResolvedValue();
    confirmMock.mockReset();
  });

  it('clears the downloaded videos after confirmation', async () => {
    confirmMock.mockResolvedValue(true);

    render(h(ClearDownloadButton, {}));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /clear downloads/i }));
    });

    expect(confirmMock).toHaveBeenCalledWith('Clear all downloaded videos?');
    expect(cacheMocks.clearDownloadedVideos).toHaveBeenCalledTimes(1);
    expect(cacheMocks.clearCachedVideos).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is cancelled', async () => {
    confirmMock.mockResolvedValue(false);

    render(h(ClearDownloadButton, {}));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /clear downloads/i }));
    });

    expect(confirmMock).toHaveBeenCalledWith('Clear all downloaded videos?');
    expect(cacheMocks.clearDownloadedVideos).not.toHaveBeenCalled();
  });
});

describe('ClearCacheButtons', () => {
  it('renders both buttons together', () => {
    render(h(ClearCacheButtons, {}));

    expect(screen.getByRole('button', { name: /clear cache/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clear downloads/i })).toBeInTheDocument();
  });
});
