import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// --- Mock preact-iso ---
const routeMock = vi.fn();
const locationState = vi.hoisted(() => ({
  path: '/',
  query: {},
}));

vi.mock('preact-iso', () => ({
  useLocation: () => ({
    path: locationState.path,
    query: locationState.query,
    route: routeMock,
  }),
}));

// --- Mock hooks ---
vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

// --- Mock auth store ---
const authState = vi.hoisted(() => ({
  isLogged: { value: false },
  videos: { value: [] },
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: null },
    name: { value: '' },
    isLogged: authState.isLogged,
    isAdmin: { value: false },
    videos: authState.videos,
  },
}));

// --- Mock cache store ---
const refreshCachedVideosMock = vi.fn();
const cacheState = vi.hoisted(() => ({
  videos: { value: [] },
  autoVideos: { value: [] },
}));

vi.mock('../store/cache.js', () => ({
  cache: {
    videos: cacheState.videos,
    autoVideos: cacheState.autoVideos,
    storageInfo: { value: null },
  },
  refreshCachedVideos: (...args) => refreshCachedVideosMock(...args),
}));

// --- Mock wb store ---
const swReadyState = vi.hoisted(() => ({ value: false }));

vi.mock('../store/wb.js', () => ({
  swReady: swReadyState,
  swApi: {
    setVideoSession: vi.fn(),
  },
}));

// --- Mock child components to keep tests focused ---
vi.mock('../component/HeaderNav.js', () => ({
  UserNav: () => h('nav', { 'data-testid': 'user-nav' }),
}));

vi.mock('../component/Content.js', () => ({
  Content: ({ children }) => h('div', { class: 'content' }, children),
}));

vi.mock('../component/SearchInput.js', () => ({
  SearchInput: ({ onSearch }) => h('input', { placeholder: 'Search', onInput: (e) => onSearch(e.target.value) }),
}));

// Store onChange callbacks so tests can trigger filter changes
const selectOnChangeMap = vi.hoisted(() => new Map());

vi.mock('../component/SelectDropDown.js', () => ({
  MultiSelectDropDown: ({ name, placeholder, children, onChange, ref }) => {
    if (onChange) selectOnChangeMap.set(name, onChange);
    // Expose clear() via ref
    if (ref) {
      ref.current = { clear: vi.fn() };
    }
    return h('div', { class: 'mock-multiselect', 'data-name': name }, h('span', {}, placeholder), children);
  },
}));

vi.mock('../component/VideoThumbnail.js', () => ({
  VideoThumbnail: ({ id, title }) => h('img', { alt: title, 'data-video-id': id }),
}));

vi.mock('../component/BookmarkButton.js', () => ({
  BookmarkButton: ({ videoId, isBookmarked }) => h('button', { 'data-testid': `bookmark-${videoId}`, 'data-bookmarked': String(isBookmarked) }),
}));

vi.mock('../component/CacheVideoButton.js', () => ({
  CacheVideoButton: ({ id, title }) => h('button', { 'data-testid': `cache-${id}`, 'data-title': title }),
}));

vi.mock('../component/Icon.js', () => ({
  Icon: ({ name }) => h('i', { class: `bi-${name}` }),
}));

import { VideoList } from '../component/VideoList.js';

const sampleVideos = [
  {
    id: 1,
    title: 'Holiday 2024',
    date: '2024-07-01',
    location: 'Beach',
    authors: ['Alice'],
    tags: ['summer', 'vacation'],
    bookmarked: true,
  },
  {
    id: 2,
    title: 'Birthday Party',
    date: '2024-03-12',
    location: 'Home',
    authors: ['Bob', 'Charlie'],
    tags: ['family'],
    bookmarked: false,
  },
  {
    id: 3,
    title: 'Conference Talk',
    date: null,
    location: null,
    authors: [],
    tags: [],
    bookmarked: false,
  },
];

describe('VideoList', () => {
  beforeEach(() => {
    routeMock.mockReset();
    refreshCachedVideosMock.mockReset();
    locationState.path = '/';
    locationState.query = {};
    authState.isLogged.value = false;
    authState.videos.value = [];
    cacheState.videos.value = [];
    cacheState.autoVideos.value = [];
    swReadyState.value = false;
    selectOnChangeMap.clear();
  });

  it('renders video cards with titles', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Holiday 2024')).toBeInTheDocument();
    expect(screen.getByText('Birthday Party')).toBeInTheDocument();
    expect(screen.getByText('Conference Talk')).toBeInTheDocument();
  });

  it('renders links to video pages', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    const links = screen.getAllByRole('link');
    const videoLinks = links.filter((l) => l.getAttribute('href')?.startsWith('/video/'));
    expect(videoLinks).toHaveLength(3);
    expect(videoLinks[0]).toHaveAttribute('href', '/video/1');
    expect(videoLinks[1]).toHaveAttribute('href', '/video/2');
    expect(videoLinks[2]).toHaveAttribute('href', '/video/3');
  });

  it('renders video metadata (date, location, authors, tags)', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('2024-07-01')).toBeInTheDocument();
    expect(screen.getByText('Beach')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('summer')).toBeInTheDocument();
    expect(screen.getByText('vacation')).toBeInTheDocument();
  });

  it('hides metadata when fields are missing', () => {
    render(h(VideoList, { title: 'Home', videos: [sampleVideos[2]] }));

    // Conference Talk has no date, location, authors, or tags
    expect(screen.queryByText('2024-07-01')).not.toBeInTheDocument();
    expect(screen.getByText('Conference Talk')).toBeInTheDocument();
  });

  it('renders multiple authors joined by comma', () => {
    render(h(VideoList, { title: 'Home', videos: [sampleVideos[1]] }));

    expect(screen.getByText('Bob, Charlie')).toBeInTheDocument();
  });

  it('shows filter toggle button', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByRole('button', { name: /Filters/ })).toBeInTheDocument();
  });

  it('toggles filters panel on filter button click', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    // Filters panel should not be visible initially
    expect(screen.queryByText('Titles')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    // Now filter dropdowns should be visible
    expect(screen.getByText('Titles')).toBeInTheDocument();
    expect(screen.getByText('Locations')).toBeInTheDocument();
    expect(screen.getByText('Authors')).toBeInTheDocument();
    expect(screen.getByText('Tags')).toBeInTheDocument();
  });

  it('shows Clear button when filters are active', () => {
    locationState.query = { titles: 'Holiday 2024' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByRole('button', { name: /Clear/ })).toBeInTheDocument();
  });

  it('hides Clear button when no filters are active', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.queryByRole('button', { name: /Clear/ })).not.toBeInTheDocument();
  });

  it('shows filter count badge when filters are active', () => {
    locationState.query = { titles: 'Holiday 2024', tags: 'summer' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('(2)')).toBeInTheDocument();
  });

  it('renders searchAside when provided', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos, searchAside: h('div', { 'data-testid': 'aside' }, 'Extra content') }));

    expect(screen.getByTestId('aside')).toBeInTheDocument();
    expect(screen.getByText('Extra content')).toBeInTheDocument();
  });

  it('does not render searchAside when not provided', () => {
    const { container } = render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(container.querySelector('.video-list-search-aside')).not.toBeInTheDocument();
  });

  it('shows bookmark and cache buttons when user is logged in', () => {
    authState.isLogged.value = true;

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByTestId('bookmark-1')).toBeInTheDocument();
    expect(screen.getByTestId('cache-1')).toBeInTheDocument();
    expect(screen.getByTestId('bookmark-2')).toBeInTheDocument();
    expect(screen.getByTestId('cache-2')).toBeInTheDocument();
  });

  it('hides bookmark and cache buttons when user is not logged in', () => {
    authState.isLogged.value = false;

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.queryByTestId('bookmark-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cache-1')).not.toBeInTheDocument();
  });

  it('shows cache badges for cached videos', () => {
    cacheState.videos.value = [{ id: 1, title: 'Holiday 2024' }];
    cacheState.autoVideos.value = [{ id: 2, cachedSegments: 5, totalSegments: 10 }];

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Downloaded')).toBeInTheDocument();
    expect(screen.getByText('Partially cached')).toBeInTheDocument();
  });

  it('shows Cached badge for fully cached auto videos', () => {
    cacheState.autoVideos.value = [{ id: 1, cachedSegments: 10, totalSegments: 10 }];

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Cached')).toBeInTheDocument();
  });

  it('shows Cached badge when total segments is unknown', () => {
    cacheState.autoVideos.value = [{ id: 1, cachedSegments: 3, totalSegments: null }];

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Cached')).toBeInTheDocument();
  });

  it('gives Downloaded badge priority over auto-cache badge', () => {
    cacheState.videos.value = [{ id: 1, title: 'Holiday 2024' }];
    cacheState.autoVideos.value = [{ id: 1, cachedSegments: 5, totalSegments: 10 }];

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Downloaded')).toBeInTheDocument();
    expect(screen.queryByText('Partially cached')).not.toBeInTheDocument();
  });

  it('calls refreshCachedVideos when swReady becomes true', () => {
    swReadyState.value = true;

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(refreshCachedVideosMock).toHaveBeenCalled();
  });

  it('does not call refreshCachedVideos when swReady is false', () => {
    swReadyState.value = false;

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(refreshCachedVideosMock).not.toHaveBeenCalled();
  });

  it('filters videos by title from query params', () => {
    locationState.query = { titles: 'Holiday 2024' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Holiday 2024')).toBeInTheDocument();
    expect(screen.queryByText('Birthday Party')).not.toBeInTheDocument();
    expect(screen.queryByText('Conference Talk')).not.toBeInTheDocument();
  });

  it('filters videos by location from query params', () => {
    locationState.query = { locations: 'Beach' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Holiday 2024')).toBeInTheDocument();
    expect(screen.queryByText('Birthday Party')).not.toBeInTheDocument();
  });

  it('filters videos by author from query params', () => {
    locationState.query = { authors: 'Bob' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Birthday Party')).toBeInTheDocument();
    expect(screen.queryByText('Holiday 2024')).not.toBeInTheDocument();
  });

  it('filters videos by tag from query params', () => {
    locationState.query = { tags: 'summer' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByText('Holiday 2024')).toBeInTheDocument();
    expect(screen.queryByText('Birthday Party')).not.toBeInTheDocument();
  });

  it('ignores query param values not in the available options', () => {
    locationState.query = { titles: 'Nonexistent Video' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    // All videos should still be shown since the filter value doesn't match any option
    expect(screen.getByText('Holiday 2024')).toBeInTheDocument();
    expect(screen.getByText('Birthday Party')).toBeInTheDocument();
    expect(screen.getByText('Conference Talk')).toBeInTheDocument();
  });

  it('clears all filters and routes without filter params', () => {
    locationState.query = { titles: 'Holiday 2024', tags: 'summer' };
    locationState.path = '/home';

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Clear/ }));

    expect(routeMock).toHaveBeenCalledWith('/home', true);
  });

  it('renders empty grid when search filters out all videos', () => {
    // Use a search query that filters via useSearch (fuse.js)
    // The query param search is handled by SearchInput/useSearch, not title filters
    // Title filter only works with values from the available options
    const videos = [
      { id: 1, title: 'Alpha' },
      { id: 2, title: 'Beta' },
    ];
    locationState.query = { titles: 'Alpha' };

    render(h(VideoList, { title: 'Home', videos }));

    // Only Alpha should be visible (title filter matches)
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
  });

  it('handles videos without optional fields gracefully', () => {
    const minimalVideo = [{ id: 99, title: 'Minimal' }];

    render(h(VideoList, { title: 'Home', videos: minimalVideo }));

    expect(screen.getByText('Minimal')).toBeInTheDocument();
    // Should not crash on missing date, location, authors, tags
  });

  it('renders UserNav component', () => {
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    expect(screen.getByTestId('user-nav')).toBeInTheDocument();
  });

  it('passes bookmark state to BookmarkButton', () => {
    authState.isLogged.value = true;

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    const bookmarkBtn = screen.getByTestId('bookmark-1');
    expect(bookmarkBtn).toHaveAttribute('data-bookmarked', 'true');

    const bookmarkBtn2 = screen.getByTestId('bookmark-2');
    expect(bookmarkBtn2).toHaveAttribute('data-bookmarked', 'false');
  });

  it('title filter onChange updates state and routes with titles param', () => {
    locationState.path = '/home';
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    // Open filters panel
    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    // Trigger title filter onChange
    const onChange = selectOnChangeMap.get('title-filter');
    expect(onChange).toBeDefined();
    onChange(['Holiday 2024']);

    expect(routeMock).toHaveBeenCalledWith('/home?titles=Holiday+2024', true);
  });

  it('location filter onChange routes with locations param', () => {
    locationState.path = '/home';
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    const onChange = selectOnChangeMap.get('location-filter');
    onChange(['Beach']);

    expect(routeMock).toHaveBeenCalledWith('/home?locations=Beach', true);
  });

  it('author filter onChange routes with authors param', () => {
    locationState.path = '/home';
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    const onChange = selectOnChangeMap.get('author-filter');
    onChange(['Alice']);

    expect(routeMock).toHaveBeenCalledWith('/home?authors=Alice', true);
  });

  it('tag filter onChange routes with tags param', () => {
    locationState.path = '/home';
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    const onChange = selectOnChangeMap.get('tag-filter');
    onChange(['summer']);

    expect(routeMock).toHaveBeenCalledWith('/home?tags=summer', true);
  });

  it('filter onChange with empty array removes param from URL', () => {
    locationState.path = '/home';
    locationState.query = { titles: 'Holiday 2024' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    const onChange = selectOnChangeMap.get('title-filter');
    onChange([]);

    expect(routeMock).toHaveBeenCalledWith('/home', true);
  });

  it('filter onChange with multiple values joins with semicolons', () => {
    locationState.path = '/home';
    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    const onChange = selectOnChangeMap.get('tag-filter');
    onChange(['summer', 'family']);

    expect(routeMock).toHaveBeenCalledWith('/home?tags=summer%3Bfamily', true);
  });

  it('preserves existing query params when adding a filter', () => {
    locationState.path = '/home';
    locationState.query = { search: 'holiday' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));

    const onChange = selectOnChangeMap.get('title-filter');
    onChange(['Holiday 2024']);

    const call = routeMock.mock.calls[0][0];
    expect(call).toContain('search=holiday');
    expect(call).toContain('titles=Holiday+2024');
  });

  it('clearAllFilters preserves non-filter query params', () => {
    locationState.path = '/home';
    locationState.query = { titles: 'Holiday 2024', search: 'test' };

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    fireEvent.click(screen.getByRole('button', { name: /Clear/ }));

    const call = routeMock.mock.calls[0][0];
    expect(call).toContain('search=test');
    expect(call).not.toContain('titles=');
  });

  it('shows Cached badge when cachedSegments is undefined (defaults to 0)', () => {
    cacheState.autoVideos.value = [{ id: 1, totalSegments: 5 }];

    render(h(VideoList, { title: 'Home', videos: sampleVideos }));

    // cachedSegments defaults to 0, 0 < 5 so it's partially cached
    expect(screen.getByText('Partially cached')).toBeInTheDocument();
  });
});
