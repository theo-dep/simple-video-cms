import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const loadUsersMock = vi.hoisted(() => vi.fn());
const loadVideosMock = vi.hoisted(() => vi.fn());
const invalidateGroupsMock = vi.hoisted(() => vi.fn());
const adminAddGroupMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/new-group', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminAddGroup: (...args) => adminAddGroupMock(...args),
  },
}));

vi.mock('../store/admin.js', () => ({
  users: { value: null },
  videos: { value: null },
  loadUsers: loadUsersMock,
  loadVideos: loadVideosMock,
  invalidateGroups: invalidateGroupsMock,
}));

import AdminNewGroup from '../pages/AdminNewGroup.js';
import { users, videos } from '../store/admin.js';

function selectOption(label) {
  const option = screen.getAllByText(label).find((el) => el.closest('.select-dropdown-option'));
  fireEvent.click(option);
}

describe('AdminNewGroup page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    loadUsersMock.mockReset();
    loadVideosMock.mockReset();
    invalidateGroupsMock.mockReset();
    adminAddGroupMock.mockReset();
    users.value = null;
    videos.value = null;
  });

  it('loads the users and videos while they are missing', () => {
    render(h(AdminNewGroup, {}));

    expect(loadUsersMock).toHaveBeenCalled();
    expect(loadVideosMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('creates a group without users or videos and routes to the group list', async () => {
    users.value = [];
    videos.value = [];
    adminAddGroupMock.mockResolvedValue({ status: 201 });

    render(h(AdminNewGroup, {}));

    expect(loadUsersMock).not.toHaveBeenCalled();
    fireEvent.input(screen.getByPlaceholderText('Name'), { target: { value: 'NewGroup' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(adminAddGroupMock).toHaveBeenCalledWith('NewGroup', [], []);
    });
    expect(invalidateGroupsMock).toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/group-list');
  });

  it('creates a group with selected users and videos', async () => {
    users.value = [
      { id: 2, name: 'bob' },
      { id: 3, name: 'alice' },
    ];
    videos.value = [{ id: 5, title: 'Clip' }];
    adminAddGroupMock.mockResolvedValue({ status: 201 });

    const { container } = render(h(AdminNewGroup, {}));

    fireEvent.input(screen.getByPlaceholderText('Name'), { target: { value: 'NewGroup' } });

    fireEvent.click(screen.getByText('Add users to group (optional)'));
    selectOption('bob');
    fireEvent.click(screen.getByText('Add videos to group (optional)'));
    selectOption('Clip');

    const userSelect = container.querySelector('select[name="user-ids"]');
    const videoSelect = container.querySelector('select[name="video-ids"]');
    expect(Array.from(userSelect.selectedOptions).map((o) => o.value)).toEqual(['2']);
    expect(Array.from(videoSelect.selectedOptions).map((o) => o.value)).toEqual(['5']);

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(adminAddGroupMock).toHaveBeenCalledWith('NewGroup', ['2'], ['5']);
    });
    expect(routeMock).toHaveBeenCalledWith('/admin/group-list');
  });

  it('rejects a name with special characters before calling the API', async () => {
    users.value = [];
    videos.value = [];

    render(h(AdminNewGroup, {}));

    fireEvent.input(screen.getByPlaceholderText('Name'), { target: { value: 'bad#name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(adminAddGroupMock).not.toHaveBeenCalled();
    expect(routeMock).not.toHaveBeenCalled();
  });
});
