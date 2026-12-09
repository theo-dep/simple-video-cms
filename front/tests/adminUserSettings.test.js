import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const loadAdminMock = vi.hoisted(() => vi.fn());
const loadUserMock = vi.hoisted(() => vi.fn());
const loadGroupsMock = vi.hoisted(() => vi.fn());
const loadVideosMock = vi.hoisted(() => vi.fn());
const invalidateAdminListsMock = vi.hoisted(() => vi.fn());
const adminUpdateAdminMock = vi.hoisted(() => vi.fn());
const adminUpdateUserMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/user-settings/2', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminUpdateAdmin: (...args) => adminUpdateAdminMock(...args),
    adminUpdateUser: (...args) => adminUpdateUserMock(...args),
  },
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../store/admin.js', () => ({
  selectedAdmin: { value: null },
  selectedUser: { value: null },
  admins: { value: null },
  groups: { value: null },
  videos: { value: null },
  loadAdmin: loadAdminMock,
  loadUser: loadUserMock,
  loadGroups: loadGroupsMock,
  loadVideos: loadVideosMock,
  invalidateAdminLists: invalidateAdminListsMock,
}));

import { AdminUserSettings, AdminAdminSettings } from '../pages/AdminUserSettings.js';
import { selectedAdmin, selectedUser, admins, groups, videos } from '../store/admin.js';

const user = { id: 2, name: 'bob', groups: [{ id: 1, name: 'Team' }], videos: [{ id: 5, title: 'Clip' }] };

describe('AdminUserSettings page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadAdminMock.mockReset();
    loadUserMock.mockReset();
    loadGroupsMock.mockReset();
    loadVideosMock.mockReset();
    invalidateAdminListsMock.mockReset();
    adminUpdateAdminMock.mockReset();
    adminUpdateUserMock.mockReset();
    selectedAdmin.value = null;
    selectedUser.value = null;
    admins.value = null;
    groups.value = null;
    videos.value = null;
  });

  it('loads the user, groups and videos while they are missing', () => {
    render(h(AdminUserSettings, { userId: '2' }));

    expect(loadUserMock).toHaveBeenCalledWith(2);
    expect(loadGroupsMock).toHaveBeenCalled();
    expect(loadVideosMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the form with the username and preselected groups and videos', () => {
    selectedUser.value = user;
    groups.value = [
      { id: 1, name: 'Team' },
      { id: 3, name: 'Other' },
    ];
    videos.value = [{ id: 5, title: 'Clip' }];

    const { container } = render(h(AdminUserSettings, { userId: '2' }));

    expect(loadUserMock).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('Username')).toHaveValue('bob');
    expect(screen.getByText('Change username and groups')).toBeInTheDocument();
    const groupSelect = container.querySelector('select[name="group-ids"]');
    const videoSelect = container.querySelector('select[name="video-ids"]');
    expect(Array.from(groupSelect.selectedOptions).map((o) => o.value)).toEqual(['1']);
    expect(Array.from(videoSelect.selectedOptions).map((o) => o.value)).toEqual(['5']);
  });

  it('renders the form for a user without groups nor videos', () => {
    selectedUser.value = { id: 2, name: 'bob' };
    groups.value = [{ id: 1, name: 'Team' }];
    videos.value = [{ id: 5, title: 'Clip' }];

    const { container } = render(h(AdminUserSettings, { userId: '2' }));

    expect(screen.getByPlaceholderText('Username')).toHaveValue('bob');
    expect(Array.from(container.querySelector('select[name="group-ids"]').selectedOptions)).toEqual([]);
    expect(Array.from(container.querySelector('select[name="video-ids"]').selectedOptions)).toEqual([]);
  });

  it('updates the user with the same name and routes to the user list', async () => {
    selectedUser.value = user;
    groups.value = [{ id: 1, name: 'Team' }];
    videos.value = [{ id: 5, title: 'Clip' }];
    confirmMock.mockResolvedValue(true);
    adminUpdateUserMock.mockResolvedValue({ status: 204 });

    render(h(AdminUserSettings, { userId: '2' }));

    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update bob?');
    });
    await waitFor(() => {
      expect(adminUpdateUserMock).toHaveBeenCalledWith(2, 'bob', ['1'], ['5']);
    });
    expect(invalidateAdminListsMock).toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/user-list');
  });

  it('asks a different confirmation when the name changes', async () => {
    selectedUser.value = user;
    groups.value = [];
    videos.value = [];
    confirmMock.mockResolvedValue(true);
    adminUpdateUserMock.mockResolvedValue({ status: 204 });

    render(h(AdminUserSettings, { userId: '2' }));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'robert' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update bob to robert?');
    });
    await waitFor(() => {
      expect(adminUpdateUserMock).toHaveBeenCalledWith(2, 'robert', [], []);
    });
  });

  it('does not call the API when the confirmation is cancelled', async () => {
    selectedUser.value = user;
    groups.value = [];
    videos.value = [];
    confirmMock.mockResolvedValue(false);

    render(h(AdminUserSettings, { userId: '2' }));

    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalled();
    });
    expect(adminUpdateUserMock).not.toHaveBeenCalled();
    expect(routeMock).not.toHaveBeenCalled();
  });

  it('rejects a username with special characters before calling the API', async () => {
    selectedUser.value = user;
    groups.value = [];
    videos.value = [];

    render(h(AdminUserSettings, { userId: '2' }));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'bad#name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(adminUpdateUserMock).not.toHaveBeenCalled();
  });
});

describe('AdminAdminSettings page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadAdminMock.mockReset();
    loadUserMock.mockReset();
    loadGroupsMock.mockReset();
    loadVideosMock.mockReset();
    invalidateAdminListsMock.mockReset();
    adminUpdateAdminMock.mockReset();
    adminUpdateUserMock.mockReset();
    selectedAdmin.value = null;
    selectedUser.value = null;
    admins.value = null;
    groups.value = null;
    videos.value = null;
  });

  it('loads the admin while it is missing', () => {
    render(h(AdminAdminSettings, { adminId: '1' }));

    expect(loadAdminMock).toHaveBeenCalledWith(1);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('does not load the groups and videos nor render their selects for an admin', () => {
    selectedAdmin.value = { id: 1, name: 'root' };
    admins.value = [{ id: 1, name: 'root' }];

    render(h(AdminAdminSettings, { adminId: '1' }));

    expect(loadAdminMock).not.toHaveBeenCalled();
    expect(loadGroupsMock).not.toHaveBeenCalled();
    expect(loadVideosMock).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('Username')).toHaveValue('root');
    expect(screen.getByText('Change admin name')).toBeInTheDocument();
    expect(screen.queryByText('Add groups to user (optional)')).not.toBeInTheDocument();
    expect(screen.queryByText('Add videos to user (optional)')).not.toBeInTheDocument();
  });

  it('updates the admin, resets the admin list and routes to it', async () => {
    selectedAdmin.value = { id: 1, name: 'root' };
    admins.value = [{ id: 1, name: 'root' }];
    confirmMock.mockResolvedValue(true);
    adminUpdateAdminMock.mockResolvedValue({ status: 204 });

    render(h(AdminAdminSettings, { adminId: '1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update root?');
    });
    await waitFor(() => {
      expect(adminUpdateAdminMock).toHaveBeenCalledWith(1, 'root');
    });
    expect(admins.value).toBeNull();
    expect(adminUpdateUserMock).not.toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/admin-list');
  });

  it('does not call the API when the confirmation is cancelled', async () => {
    selectedAdmin.value = { id: 1, name: 'root' };
    admins.value = [{ id: 1, name: 'root' }];
    confirmMock.mockResolvedValue(false);

    render(h(AdminAdminSettings, { adminId: '1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalled();
    });
    expect(adminUpdateAdminMock).not.toHaveBeenCalled();
    expect(admins.value).not.toBeNull();
    expect(routeMock).not.toHaveBeenCalled();
  });
});
