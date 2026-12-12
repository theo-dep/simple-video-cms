import { render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const videoListProps = vi.hoisted(() => ({ current: null }));

vi.mock('../component/VideoList.js', () => ({
  VideoList: (props) => {
    videoListProps.current = props;
    return h('div', null, props.title);
  },
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: 1 },
    name: { value: 'alice' },
    isLogged: { value: true },
    isAdmin: { value: false },
    videos: { value: [] },
  },
  refreshed: { value: false },
}));

import Bookmarks from '../pages/Bookmarks.js';
import { user, refreshed } from '../store/auth.js';

describe('Bookmarks page', () => {
  beforeEach(() => {
    videoListProps.current = null;
    refreshed.value = false;
    user.videos.value = [];
  });

  it('shows the loader while the user is not refreshed', () => {
    render(h(Bookmarks, {}));

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(videoListProps.current).toBeNull();
  });

  it('renders only the bookmarked videos once refreshed', () => {
    user.videos.value = [
      { id: 1, title: 'Clip 1', bookmarked: true },
      { id: 2, title: 'Clip 2', bookmarked: false },
      { id: 3, title: 'Clip 3', bookmarked: true },
    ];
    refreshed.value = true;

    render(h(Bookmarks, {}));

    expect(videoListProps.current.title).toBe('Bookmarks');
    expect(videoListProps.current.videos).toEqual([
      { id: 1, title: 'Clip 1', bookmarked: true },
      { id: 3, title: 'Clip 3', bookmarked: true },
    ]);
  });

  it('renders an empty list when no video is bookmarked', () => {
    user.videos.value = [{ id: 2, title: 'Clip 2', bookmarked: false }];
    refreshed.value = true;

    render(h(Bookmarks, {}));

    expect(videoListProps.current.videos).toEqual([]);
  });
});
