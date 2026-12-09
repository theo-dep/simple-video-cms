import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const useTitleMock = vi.fn();
const loadGroupsMock = vi.hoisted(() => vi.fn());
const loadVideosMock = vi.hoisted(() => vi.fn());
const invalidateUsersMock = vi.hoisted(() => vi.fn());
const invalidateAdminsMock = vi.hoisted(() => vi.fn());
const adminAddUserMock = vi.hoisted(() => vi.fn());
const adminAddAdminMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/new-user', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: (...args) => useTitleMock(...args),
}));

vi.mock('../api.js', () => ({
  api: {
    adminAddUser: (...args) => adminAddUserMock(...args),
    adminAddAdmin: (...args) => adminAddAdminMock(...args),
  },
}));

vi.mock('../store/admin.js', () => ({
  groups: { value: null },
  videos: { value: null },
  loadGroups: loadGroupsMock,
  loadVideos: loadVideosMock,
  invalidateUsers: invalidateUsersMock,
  invalidateAdmins: invalidateAdminsMock,
}));

import { AdminNewUser, AdminNewAdmin } from '../pages/AdminNewUser.js';
import { groups, videos } from '../store/admin.js';

// open a dropdown by its placeholder, then click the option row (the label is
// also present in the hidden native <select>, hence the closest() filter)
function selectOption(placeholder, label) {
  fireEvent.click(screen.getByText(placeholder));
  const option = screen.getAllByText(label).find((el) => el.closest('.select-dropdown-option'));
  fireEvent.click(option);
}

describe('AdminNewUser page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    useTitleMock.mockReset();
    loadGroupsMock.mockReset();
    loadVideosMock.mockReset();
    invalidateUsersMock.mockReset();
    invalidateAdminsMock.mockReset();
    adminAddUserMock.mockReset();
    adminAddAdminMock.mockReset();
    groups.value = null;
    videos.value = null;
  });

  it('loads the groups and videos while they are missing', () => {
    render(h(AdminNewUser, {}));

    expect(loadGroupsMock).toHaveBeenCalled();
    expect(loadVideosMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('creates a user and routes to the user list', async () => {
    groups.value = [];
    videos.value = [];
    adminAddUserMock.mockResolvedValue({ status: 201 });

    render(h(AdminNewUser, {}));

    expect(useTitleMock).toHaveBeenCalledWith('New User');
    expect(screen.getByText('Add a new user')).toBeInTheDocument();
    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'newuser' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(adminAddUserMock).toHaveBeenCalledWith('newuser', [], []);
    });
    expect(invalidateUsersMock).toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/user-list');
  });

  it('creates a user with the selected groups and videos', async () => {
    groups.value = [{ id: '1', name: 'Team' }];
    videos.value = [{ id: '5', title: 'Movie' }];
    adminAddUserMock.mockResolvedValue({ status: 201 });

    render(h(AdminNewUser, {}));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'newuser' } });
    selectOption('Add groups to user (optional)', 'Team');
    selectOption('Add videos to user (optional)', 'Movie');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(adminAddUserMock).toHaveBeenCalledWith('newuser', ['1'], ['5']);
    });
    expect(invalidateUsersMock).toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/user-list');
  });

  it('rejects a username with special characters before calling the API', async () => {
    groups.value = [];
    videos.value = [];

    render(h(AdminNewUser, {}));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'bad#name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(adminAddUserMock).not.toHaveBeenCalled();
    expect(routeMock).not.toHaveBeenCalled();
  });
});

describe('AdminNewAdmin page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    useTitleMock.mockReset();
    loadGroupsMock.mockReset();
    loadVideosMock.mockReset();
    invalidateUsersMock.mockReset();
    invalidateAdminsMock.mockReset();
    adminAddUserMock.mockReset();
    adminAddAdminMock.mockReset();
    groups.value = null;
    videos.value = null;
  });

  it('does not load the groups and videos for an admin', () => {
    render(h(AdminNewAdmin, {}));

    expect(loadGroupsMock).not.toHaveBeenCalled();
    expect(loadVideosMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('creates an admin without group or video selects and routes to the admin list', async () => {
    adminAddAdminMock.mockResolvedValue({ status: 201 });

    render(h(AdminNewAdmin, {}));

    expect(useTitleMock).toHaveBeenCalledWith('New Admin');
    expect(screen.getByText('Add a new admin')).toBeInTheDocument();
    expect(screen.queryByText('Add groups to user (optional)')).not.toBeInTheDocument();
    expect(screen.queryByText('Add videos to user (optional)')).not.toBeInTheDocument();

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'root2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(adminAddAdminMock).toHaveBeenCalledWith('root2');
    });
    expect(adminAddUserMock).not.toHaveBeenCalled();
    expect(invalidateAdminsMock).toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/admin-list');
  });
});
