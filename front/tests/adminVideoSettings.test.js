import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const adminUpdateVideoMock = vi.hoisted(() => vi.fn());
const invalidateAdminListsMock = vi.hoisted(() => vi.fn());
const storeMocks = vi.hoisted(() => ({
  loadVideo: vi.fn(),
  loadGroups: vi.fn(),
  loadUsers: vi.fn(),
  loadLocations: vi.fn(),
  loadAuthors: vi.fn(),
  loadTags: vi.fn(),
  loadVideos: vi.fn(),
  onAddedLocation: vi.fn(),
  onEditLocation: vi.fn(),
  onDeletedLocation: vi.fn(),
  onAddedAuthor: vi.fn(),
  onEditAuthor: vi.fn(),
  onDeletedAuthor: vi.fn(),
  onAddedTag: vi.fn(),
  onEditTag: vi.fn(),
  onDeletedTag: vi.fn(),
}));

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/video-settings/5', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminUpdateVideo: (...args) => adminUpdateVideoMock(...args),
  },
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../store/admin.js', () => ({
  selectedVideo: { value: null },
  groups: { value: null },
  users: { value: null },
  locations: { value: null },
  authors: { value: null },
  tags: { value: null },
  videos: { value: null },
  invalidateAdminLists: invalidateAdminListsMock,
  ...storeMocks,
}));

vi.mock('../store/auth.js', () => ({
  refreshRequested: { value: false },
}));

import AdminVideoSettings from '../pages/AdminVideoSettings.js';
import { selectedVideo, groups, users, locations, authors, tags, videos } from '../store/admin.js';
import { refreshRequested } from '../store/auth.js';

const video = {
  id: 5,
  title: 'Clip',
  date: '2024-01-01',
  location: { id: 1, name: 'Gym' },
  authors: [{ id: 1, name: 'Coach' }],
  tags: [{ id: 2, name: 'tech' }],
  groups: [{ id: 1, name: 'Team' }],
  users: [{ id: 2, name: 'bob' }],
};

function loadedLists() {
  selectedVideo.value = video;
  locations.value = [
    { id: 1, name: 'Gym' },
    { id: 3, name: 'Park' },
  ];
  authors.value = [{ id: 1, name: 'Coach' }];
  tags.value = [{ id: 2, name: 'tech' }];
  groups.value = [{ id: 1, name: 'Team' }];
  users.value = [{ id: 2, name: 'bob' }];
  videos.value = [
    { id: 5, title: 'Clip', date: '2024-01-01', location: { name: 'Gym' }, authors: [{ name: 'Coach' }] },
    { id: 6, title: 'Other', date: '2024-03-03', location: null, authors: [] },
  ];
}

describe('AdminVideoSettings page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    adminUpdateVideoMock.mockReset();
    invalidateAdminListsMock.mockReset();
    Object.values(storeMocks).forEach((m) => m.mockReset());
    selectedVideo.value = null;
    groups.value = null;
    users.value = null;
    locations.value = null;
    authors.value = null;
    tags.value = null;
    videos.value = null;
    refreshRequested.value = false;
  });

  it('loads the video and shows a loader while it is missing', () => {
    render(h(AdminVideoSettings, { videoId: '5' }));

    expect(storeMocks.loadVideo).toHaveBeenCalledWith(5);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('prefills the form with the video data and preselected options', async () => {
    loadedLists();

    const { container } = render(h(AdminVideoSettings, { videoId: '5' }));

    expect(storeMocks.loadVideo).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    expect(screen.getByPlaceholderText('Video date (optional)')).toHaveValue('2024-01-01');

    const locationSelect = container.querySelector('select[name="location-id"]');
    const authorSelect = container.querySelector('select[name="author-ids"]');
    const tagSelect = container.querySelector('select[name="tag-ids"]');
    const groupSelect = container.querySelector('select[name="group-ids"]');
    const userSelect = container.querySelector('select[name="user-ids"]');
    expect(Array.from(locationSelect.selectedOptions).map((o) => o.value)).toEqual(['1']);
    expect(Array.from(authorSelect.selectedOptions).map((o) => o.value)).toEqual(['1']);
    expect(Array.from(tagSelect.selectedOptions).map((o) => o.value)).toEqual(['2']);
    expect(Array.from(groupSelect.selectedOptions).map((o) => o.value)).toEqual(['1']);
    expect(Array.from(userSelect.selectedOptions).map((o) => o.value)).toEqual(['2']);
  });

  it('renders the form for a video without date, location, authors, tags, groups nor users', async () => {
    selectedVideo.value = { id: 5, title: 'Bare' };
    locations.value = [{ id: 1, name: 'Gym' }];
    authors.value = [{ id: 1, name: 'Coach' }];
    tags.value = [{ id: 2, name: 'tech' }];
    groups.value = [{ id: 1, name: 'Team' }];
    users.value = [{ id: 2, name: 'bob' }];
    videos.value = [];

    const { container } = render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Bare');
    });
    expect(screen.getByPlaceholderText('Video date (optional)')).toHaveValue('');
    for (const name of ['location-id', 'author-ids', 'tag-ids', 'group-ids', 'user-ids']) {
      // the single select keeps an empty placeholder option selected (value '')
      const values = Array.from(container.querySelector(`select[name="${name}"]`).selectedOptions).map((o) => o.value);
      expect(values.filter(Boolean)).toEqual([]);
    }
  });

  it('keeps the similar videos dropdown closed until clicked and never lists the current video', async () => {
    loadedLists();

    render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    fireEvent.input(screen.getByPlaceholderText('Video title'), { target: { value: 'Oth' } });

    expect(screen.getByText('Similar videos')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Other - 2024-03-03' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Similar videos'));

    const link = screen.getByRole('link', { name: 'Other - 2024-03-03' });
    expect(link).toHaveAttribute('href', '/video/6');
    expect(screen.queryByRole('link', { name: 'Clip - 2024-01-01 - Gym - Coach' })).not.toBeInTheDocument();
  });

  it('updates the video with the same title and routes to the video list', async () => {
    loadedLists();
    confirmMock.mockResolvedValue(true);
    adminUpdateVideoMock.mockResolvedValue({ status: 204 });

    render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update Clip video?');
    });
    await waitFor(() => {
      expect(adminUpdateVideoMock).toHaveBeenCalledWith(5, 'Clip', '2024-01-01', '1', ['1'], ['2'], ['1'], ['2']);
    });
    expect(invalidateAdminListsMock).toHaveBeenCalled();
    expect(refreshRequested.value).toBe(true);
    expect(routeMock).toHaveBeenCalledWith('/admin/video-list');
  });

  it('asks a different confirmation when the title changes', async () => {
    loadedLists();
    confirmMock.mockResolvedValue(true);
    adminUpdateVideoMock.mockResolvedValue({ status: 204 });

    render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    fireEvent.input(screen.getByPlaceholderText('Video title'), { target: { value: 'NewClip' } });
    fireEvent.input(screen.getByPlaceholderText('Video date (optional)'), { target: { value: '2024-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update Clip video name to NewClip?');
    });
    await waitFor(() => {
      expect(adminUpdateVideoMock).toHaveBeenCalledWith(5, 'NewClip', '2024-12-31', '1', ['1'], ['2'], ['1'], ['2']);
    });
  });

  it('does not call the API when the confirmation is cancelled', async () => {
    loadedLists();
    confirmMock.mockResolvedValue(false);

    render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalled();
    });
    expect(adminUpdateVideoMock).not.toHaveBeenCalled();
    expect(refreshRequested.value).toBe(false);
    expect(routeMock).not.toHaveBeenCalled();
  });

  it('rejects a title with special characters before calling the API', async () => {
    loadedLists();

    render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    fireEvent.input(screen.getByPlaceholderText('Video title'), { target: { value: 'bad#title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(adminUpdateVideoMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid date before calling the API', async () => {
    loadedLists();
    confirmMock.mockResolvedValue(true);

    render(h(AdminVideoSettings, { videoId: '5' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Video title')).toHaveValue('Clip');
    });
    fireEvent.input(screen.getByPlaceholderText('Video date (optional)'), { target: { value: 'soon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await screen.findByText('Date format invalid: only numbers, / and - allowed');
    expect(adminUpdateVideoMock).not.toHaveBeenCalled();
  });
});
