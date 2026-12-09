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

import Home from '../pages/Home.js';
import { user, refreshed } from '../store/auth.js';

describe('Home page', () => {
  beforeEach(() => {
    videoListProps.current = null;
    refreshed.value = false;
    user.videos.value = [];
  });

  it('shows the loader while the user is not refreshed', () => {
    render(h(Home, {}));

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(videoListProps.current).toBeNull();
  });

  it('renders the video list with the user videos once refreshed', () => {
    const videos = [
      { id: 1, title: 'Clip 1' },
      { id: 2, title: 'Clip 2' },
    ];
    user.videos.value = videos;
    refreshed.value = true;

    render(h(Home, {}));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(videoListProps.current.title).toBe('Home');
    expect(videoListProps.current.videos).toEqual(videos);
  });

  it('renders the footer', () => {
    refreshed.value = true;

    render(h(Home, {}));

    expect(screen.getByText('Open Source Project')).toBeInTheDocument();
  });
});
