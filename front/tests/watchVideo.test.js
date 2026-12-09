import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// --- Mock preact-iso ---
const routeMock = vi.fn();

vi.mock('preact-iso', () => ({
  useLocation: () => ({
    route: routeMock,
  }),
}));

// --- Mock useTitle ---
const useTitleMock = vi.fn();
vi.mock('../hook/useTitle.js', () => ({
  useTitle: (...args) => useTitleMock(...args),
}));

// --- Mock auth store ---
const authState = vi.hoisted(() => ({
  videos: { value: [] },
  isLogged: { value: false },
  refreshed: { value: false },
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: null },
    name: { value: '' },
    isLogged: authState.isLogged,
    isAdmin: { value: false },
    videos: authState.videos,
  },
  refreshed: authState.refreshed,
}));

// --- Mock lazy-loaded Video component ---
vi.mock('../component/Video.js', () => ({
  default: ({ videoId }) => h('div', { 'data-testid': 'video-player', 'data-video-id': videoId }),
}));

// --- Mock child components ---
vi.mock('../component/HeaderNav.js', () => ({
  UserNav: () => h('nav', { 'data-testid': 'user-nav' }),
}));

vi.mock('../component/InfoContent.js', () => ({
  InfoContent: ({ children, class: cls }) => h('div', { class: `info ${cls || ''}` }, children),
}));

vi.mock('../component/Footer.js', () => ({
  Footer: () => h('footer', { 'data-testid': 'footer' }),
}));

vi.mock('../component/Loader.js', () => ({
  Loader: () => h('div', { role: 'status', 'aria-label': 'Loading' }),
}));

vi.mock('../component/ShareButton.js', () => ({
  ShareButton: () => h('button', { 'data-testid': 'share-button' }, 'Share'),
}));

vi.mock('../component/BookmarkButton.js', () => ({
  BookmarkButton: ({ videoId, isBookmarked }) =>
    h('button', { 'data-testid': `bookmark-${videoId}`, 'data-bookmarked': String(isBookmarked) }, 'Bookmark'),
}));

vi.mock('../component/CacheVideoButton.js', () => ({
  CacheVideoButton: ({ id }) => h('button', { 'data-testid': `cache-${id}` }, 'Cache'),
}));

vi.mock('../component/Icon.js', () => ({
  Icon: ({ name }) => h('i', { class: `bi-${name}` }),
}));

import WatchVideo from '../pages/WatchVideo.js';

const sampleVideo = {
  id: 1,
  title: 'My Awesome Video',
  date: '2024-07-01',
  location: 'Beach',
  authors: ['Alice', 'Bob'],
  tags: ['summer', 'vacation'],
  bookmarked: true,
};

describe('WatchVideo page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    useTitleMock.mockReset();
    authState.videos.value = [];
    authState.isLogged.value = false;
    authState.refreshed.value = false;
  });

  it('shows loader when auth is not yet refreshed', () => {
    authState.refreshed.value = false;

    render(h(WatchVideo, { videoId: '1' }));

    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
  });

  it('shows video title and player when video is found', async () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'My Awesome Video' })).toBeInTheDocument();
    expect(await screen.findByTestId('video-player')).toBeInTheDocument();
    expect(screen.getByTestId('video-player')).toHaveAttribute('data-video-id', '1');
  });

  it('shows access restricted when video is not found', () => {
    authState.refreshed.value = true;
    authState.videos.value = [];

    render(h(WatchVideo, { videoId: '99' }));

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
    expect(screen.getByText(/don't have permission/)).toBeInTheDocument();
  });

  it('shows access restricted when videoId does not match any video', () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '999' }));

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
  });

  it('routes to /login when clicking the login link', () => {
    authState.refreshed.value = true;
    authState.videos.value = [];

    render(h(WatchVideo, { videoId: '99' }));

    fireEvent.click(screen.getByText('Log in to continue'));

    expect(routeMock).toHaveBeenCalledWith('/login');
  });

  it('sets the page title to the video title', () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    expect(useTitleMock).toHaveBeenCalledWith('My Awesome Video');
  });

  it('sets the page title to "Watch Video" when video not found', () => {
    authState.refreshed.value = true;
    authState.videos.value = [];

    render(h(WatchVideo, { videoId: '99' }));

    expect(useTitleMock).toHaveBeenCalledWith('Watch Video');
  });

  it('shows bookmark and cache buttons when user is logged in', async () => {
    authState.refreshed.value = true;
    authState.isLogged.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    expect(await screen.findByTestId('bookmark-1')).toBeInTheDocument();
    expect(await screen.findByTestId('cache-1')).toBeInTheDocument();
  });

  it('hides bookmark and cache buttons when user is not logged in', async () => {
    authState.refreshed.value = true;
    authState.isLogged.value = false;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    // Wait for the lazy component to load first
    await screen.findByRole('heading', { level: 1, name: 'My Awesome Video' });

    expect(screen.queryByTestId('bookmark-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cache-1')).not.toBeInTheDocument();
  });

  it('always shows the share button', async () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    expect(await screen.findByTestId('share-button')).toBeInTheDocument();
  });

  it('shows video metadata (date, location, authors, tags)', async () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    await screen.findByRole('heading', { level: 1, name: 'My Awesome Video' });

    expect(screen.getByText('2024-07-01')).toBeInTheDocument();
    expect(screen.getByText('Beach')).toBeInTheDocument();
    expect(screen.getByText('Alice, Bob')).toBeInTheDocument();
    expect(screen.getByText('summer')).toBeInTheDocument();
    expect(screen.getByText('vacation')).toBeInTheDocument();
  });

  it('hides metadata fields that are empty', async () => {
    authState.refreshed.value = true;
    authState.videos.value = [
      {
        id: 2,
        title: 'Minimal Video',
        date: null,
        location: null,
        authors: [],
        tags: [],
        bookmarked: false,
      },
    ];

    render(h(WatchVideo, { videoId: '2' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Minimal Video' })).toBeInTheDocument();
    // No metadata items should be rendered
    expect(screen.queryByText('2024-07-01')).not.toBeInTheDocument();
  });

  it('renders UserNav and Footer', async () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    expect(screen.getByTestId('user-nav')).toBeInTheDocument();
    expect(screen.getByTestId('footer')).toBeInTheDocument();
  });

  it('matches videoId as number (string videoId prop)', async () => {
    authState.refreshed.value = true;
    authState.videos.value = [sampleVideo];

    // videoId comes as string from route params
    render(h(WatchVideo, { videoId: '1' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'My Awesome Video' })).toBeInTheDocument();
  });

  it('passes correct props to BookmarkButton', async () => {
    authState.refreshed.value = true;
    authState.isLogged.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    const bookmarkBtn = await screen.findByTestId('bookmark-1');
    expect(bookmarkBtn).toHaveAttribute('data-bookmarked', 'true');
  });

  it('passes correct props to CacheVideoButton', async () => {
    authState.refreshed.value = true;
    authState.isLogged.value = true;
    authState.videos.value = [sampleVideo];

    render(h(WatchVideo, { videoId: '1' }));

    const cacheBtn = await screen.findByTestId('cache-1');
    expect(cacheBtn).toBeInTheDocument();
  });
});
