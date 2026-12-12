import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const loadVideosMock = vi.hoisted(() => vi.fn());
const invalidateVideosMock = vi.hoisted(() => vi.fn());
const adminDeleteVideoMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/video-list', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminDeleteVideo: (...args) => adminDeleteVideoMock(...args),
    adminDownloadVideoPath: (videoId) => `/api/admin/download-video/${videoId}`,
  },
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../store/admin.js', () => ({
  selectedVideo: { value: null },
  videos: { value: null },
  loadVideos: loadVideosMock,
  invalidateVideos: invalidateVideosMock,
}));

vi.mock('../store/auth.js', () => ({
  refreshRequested: { value: false },
}));

import AdminVideoList from '../pages/AdminVideoList.js';
import { selectedVideo, videos } from '../store/admin.js';
import { refreshRequested } from '../store/auth.js';

const videoList = [
  {
    id: 5,
    title: 'Clip',
    date: '2024-01-01',
    location: { name: 'Gym' },
    authors: [{ name: 'Coach' }],
    tags: [{ name: 'tech' }],
    groups: [{ name: 'Team' }],
    users: [{ name: 'bob' }],
  },
  { id: 6, title: 'Other', date: '2024-02-02', location: null, authors: [], tags: [] },
];

describe('AdminVideoList page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadVideosMock.mockReset();
    invalidateVideosMock.mockReset();
    adminDeleteVideoMock.mockReset();
    selectedVideo.value = null;
    videos.value = null;
    refreshRequested.value = false;
  });

  it('loads the videos and shows a loader while they are missing', () => {
    render(h(AdminVideoList, {}));

    expect(loadVideosMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the video rows with title link, date and location', () => {
    videos.value = videoList;

    render(h(AdminVideoList, {}));

    expect(loadVideosMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'List of videos' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clip' })).toHaveAttribute('href', '/video/5');
    expect(screen.getByText('2024-01-01')).toBeInTheDocument();
    expect(screen.getByText('Gym')).toBeInTheDocument();
    expect(screen.getByText('Other')).toBeInTheDocument();
    expect(screen.getByText('2024-02-02')).toBeInTheDocument();
  });

  it('sorts the rows by location when the Location header is clicked', () => {
    videos.value = [
      { id: 1, title: 'aaa', date: '2024-01-01', location: { name: 'Alps' }, authors: [], tags: [] },
      { id: 2, title: 'bbb', date: '2024-01-02', location: { name: 'Zoo' }, authors: [], tags: [] },
    ];

    const { container } = render(h(AdminVideoList, {}));

    // initial sort: title ascending
    let rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('aaa');
    expect(rows[1]).toHaveTextContent('bbb');

    fireEvent.click(screen.getByText('Location'));

    // location descending: Zoo before Alps
    rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('bbb');
    expect(rows[1]).toHaveTextContent('aaa');
  });

  it('sorts the rows by date when the Date header is clicked', () => {
    videos.value = [
      { id: 1, title: 'aaa', date: '2024-01-01', location: null, authors: [], tags: [] },
      { id: 2, title: 'bbb', date: '2024-06-01', location: null, authors: [], tags: [] },
    ];

    const { container } = render(h(AdminVideoList, {}));

    // initial sort: title ascending
    let rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('aaa');
    expect(rows[1]).toHaveTextContent('bbb');

    fireEvent.click(screen.getByText('Date'));

    // date descending: the newest video comes first
    rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('bbb');
    expect(rows[1]).toHaveTextContent('aaa');
  });

  it('shows the download link and routes to the video settings on update', () => {
    videos.value = videoList;

    render(h(AdminVideoList, {}));

    fireEvent.click(screen.getByText('Clip'));

    const download = screen.getByRole('link', { name: /Download/ });
    expect(download).toHaveAttribute('href', '/api/admin/download-video/5');
    expect(download).toHaveAttribute('download', 'Clip.mp4');

    fireEvent.click(screen.getByText('Update'));

    expect(selectedVideo.value).toEqual(videoList[0]);
    expect(routeMock).toHaveBeenCalledWith('/admin/video-settings/5');
  });

  it('shows the authors, tags and rights in the expanded row', () => {
    videos.value = videoList;

    render(h(AdminVideoList, {}));

    fireEvent.click(screen.getByText('Clip'));

    expect(screen.getByText('Authors')).toBeInTheDocument();
    expect(screen.getByText('Coach')).toBeInTheDocument();
    expect(screen.getByText('Tags')).toBeInTheDocument();
    expect(screen.getByText('tech')).toBeInTheDocument();
    expect(screen.getByText('Group Rights')).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getByText('User Rights')).toBeInTheDocument();
    expect(screen.getByText('bob')).toBeInTheDocument();
  });

  it('shows no rights info for a video without authors, tags nor rights', () => {
    videos.value = videoList;

    render(h(AdminVideoList, {}));

    fireEvent.click(screen.getByText('Other'));
    const row = screen.getByText('Other').closest('.list-row');

    expect(within(row).queryByText('Authors')).not.toBeInTheDocument();
    expect(within(row).queryByText('Tags')).not.toBeInTheDocument();
    expect(within(row).queryByText('Group Rights')).not.toBeInTheDocument();
    expect(within(row).queryByText('User Rights')).not.toBeInTheDocument();
  });

  it('deletes a video on confirm, invalidates the list and refreshes the user', async () => {
    videos.value = videoList;
    confirmMock.mockResolvedValue(true);
    adminDeleteVideoMock.mockResolvedValue({ status: 204 });

    render(h(AdminVideoList, {}));

    fireEvent.click(screen.getByText('Clip'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete Clip video?');
    });
    await waitFor(() => {
      expect(adminDeleteVideoMock).toHaveBeenCalledWith(5);
    });
    expect(invalidateVideosMock).toHaveBeenCalled();
    expect(refreshRequested.value).toBe(true);
    expect(loadVideosMock).toHaveBeenCalled();
  });

  it('does nothing when the delete confirmation is cancelled', async () => {
    videos.value = videoList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminVideoList, {}));

    fireEvent.click(screen.getByText('Clip'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete Clip video?');
    });
    expect(adminDeleteVideoMock).not.toHaveBeenCalled();
    expect(refreshRequested.value).toBe(false);
    expect(loadVideosMock).not.toHaveBeenCalled();
  });
});
