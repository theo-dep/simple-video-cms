import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ShareButton } from '../component/ShareButton.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ShareButton — native share available', () => {
  it('shows Share label and uses navigator.share', async () => {
    const shareMock = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { ...navigator, share: shareMock });

    render(h(ShareButton));

    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledWith({ title: window.title, url: location.href });
    });
  });

  it('handles AbortError silently', async () => {
    const shareMock = vi.fn().mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    vi.stubGlobal('navigator', { ...navigator, share: shareMock });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(h(ShareButton));

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(shareMock).toHaveBeenCalled();
    });
    expect(console.error).not.toHaveBeenCalled();
  });

  it('logs non-AbortError share failures', async () => {
    const shareMock = vi.fn().mockRejectedValue(new Error('share failed'));
    vi.stubGlobal('navigator', { ...navigator, share: shareMock });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(h(ShareButton));

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(console.error).toHaveBeenCalledWith('Share failed:', expect.any(Error));
    });
  });
});

describe('ShareButton — clipboard fallback (no native share)', () => {
  it('shows Copy link label and copies URL to clipboard', async () => {
    const writeTextMock = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', {
      ...navigator,
      share: undefined,
      clipboard: { writeText: writeTextMock },
    });

    render(h(ShareButton));

    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(location.href);
    });
  });

  it('shows Copied label after successful copy', async () => {
    vi.useFakeTimers();
    const writeTextMock = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', {
      ...navigator,
      share: undefined,
      clipboard: { writeText: writeTextMock },
    });

    render(h(ShareButton));

    fireEvent.click(screen.getByRole('button'));

    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

    // After 2 seconds, back to "Copy link"
    await vi.advanceTimersByTimeAsync(2000);
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('logs clipboard write failures', async () => {
    const writeTextMock = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', {
      ...navigator,
      share: undefined,
      clipboard: { writeText: writeTextMock },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(h(ShareButton));

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(console.error).toHaveBeenCalledWith('Clipboard write failed:', expect.any(Error));
    });
  });
});
