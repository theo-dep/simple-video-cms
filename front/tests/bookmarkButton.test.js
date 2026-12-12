import { fireEvent, render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const bookmarkMock = vi.fn();

vi.mock('../api.js', () => ({
  api: {
    bookmark: (...args) => bookmarkMock(...args),
  },
}));

const authState = vi.hoisted(() => ({
  videos: { value: [] },
  isLogged: { value: true },
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: 1 },
    name: { value: 'alice' },
    isLogged: authState.isLogged,
    isAdmin: { value: false },
    videos: authState.videos,
  },
}));

import { BookmarkButton } from '../component/BookmarkButton.js';

describe('BookmarkButton', () => {
  beforeEach(() => {
    bookmarkMock.mockReset();
    authState.videos.value = [{ id: 1, title: 'My Video', bookmarked: false }];
    authState.isLogged.value = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('renders inactive state when video is not bookmarked', () => {
    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    expect(btn).not.toHaveClass('is-active');
    expect(btn).toHaveAttribute('title', 'Add to bookmarks');
  });

  it('renders active state when video is bookmarked', () => {
    authState.videos.value = [{ id: 1, title: 'My Video', bookmarked: true }];

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: true, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    expect(btn).toHaveClass('is-active');
    expect(btn).toHaveAttribute('title', 'Remove from bookmarks');
  });

  it('toggles bookmark optimistically and calls API on click', async () => {
    bookmarkMock.mockResolvedValue({ status: 200 });

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    // Optimistic: immediately active
    expect(btn).toHaveClass('is-active');

    await waitFor(() => {
      expect(bookmarkMock).toHaveBeenCalledWith(1, true);
    });
  });

  it('reverts state on API failure when online', async () => {
    bookmarkMock.mockRejectedValue(new Error('Server error'));
    // navigator.onLine is true by default in jsdom
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    // Optimistic: immediately active
    expect(btn).toHaveClass('is-active');

    await waitFor(() => {
      expect(btn).not.toHaveClass('is-active');
    });
    expect(btn).toHaveAttribute('title', 'Server error');
  });

  it('keeps optimistic state on API failure when offline', async () => {
    bookmarkMock.mockRejectedValue(new Error('Network error'));
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    // Optimistic: immediately active
    expect(btn).toHaveClass('is-active');

    await waitFor(() => {
      expect(bookmarkMock).toHaveBeenCalledWith(1, true);
    });

    // Should stay active (offline: request is queued by SW)
    expect(btn).toHaveClass('is-active');

    // Restore onLine
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('unbookmarks a bookmarked video', async () => {
    authState.videos.value = [{ id: 1, title: 'My Video', bookmarked: true }];
    bookmarkMock.mockResolvedValue({ status: 200 });

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: true, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    // Optimistic: immediately inactive
    expect(btn).not.toHaveClass('is-active');

    await waitFor(() => {
      expect(bookmarkMock).toHaveBeenCalledWith(1, false);
    });
  });

  it('updates the user store video bookmarked field', async () => {
    bookmarkMock.mockResolvedValue({ status: 200 });

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'home' }));

    fireEvent.click(container.querySelector('.toggle-button'));

    await waitFor(() => {
      expect(authState.videos.value[0].bookmarked).toBe(true);
    });
  });

  it('shows loading state while API call is in progress', async () => {
    let resolveBookmark;
    bookmarkMock.mockReturnValue(
      new Promise((resolve) => {
        resolveBookmark = resolve;
      })
    );

    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'home' }));

    const btn = container.querySelector('.toggle-button');
    fireEvent.click(btn);

    expect(btn).toHaveClass('is-loading');

    resolveBookmark({ status: 200 });
    await waitFor(() => {
      expect(btn).not.toHaveClass('is-loading');
    });
  });

  it('passes location attribute to ToggleIconButton', () => {
    const { container } = render(h(BookmarkButton, { videoId: 1, isBookmarked: false, location: 'video' }));

    expect(container.querySelector('.toggle-button')).toHaveAttribute('location', 'video');
  });
});
