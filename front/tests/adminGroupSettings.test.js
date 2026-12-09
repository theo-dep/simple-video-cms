import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const loadGroupMock = vi.hoisted(() => vi.fn());
const loadUsersMock = vi.hoisted(() => vi.fn());
const loadVideosMock = vi.hoisted(() => vi.fn());
const invalidateAdminListsMock = vi.hoisted(() => vi.fn());
const adminUpdateGroupMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/group-settings/1', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminUpdateGroup: (...args) => adminUpdateGroupMock(...args),
  },
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../store/admin.js', () => ({
  selectedGroup: { value: null },
  users: { value: null },
  videos: { value: null },
  loadGroup: loadGroupMock,
  loadUsers: loadUsersMock,
  loadVideos: loadVideosMock,
  invalidateAdminLists: invalidateAdminListsMock,
}));

import AdminGroupSettings from '../pages/AdminGroupSettings.js';
import { selectedGroup, users, videos } from '../store/admin.js';

const group = { id: 1, name: 'Team', users: [{ id: 2, name: 'bob' }], videos: [{ id: 5, title: 'Clip' }] };

describe('AdminGroupSettings page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadGroupMock.mockReset();
    loadUsersMock.mockReset();
    loadVideosMock.mockReset();
    invalidateAdminListsMock.mockReset();
    adminUpdateGroupMock.mockReset();
    selectedGroup.value = null;
    users.value = null;
    videos.value = null;
  });

  it('loads the group, users and videos while they are missing', () => {
    render(h(AdminGroupSettings, { groupId: '1' }));

    expect(loadGroupMock).toHaveBeenCalledWith(1);
    expect(loadUsersMock).toHaveBeenCalled();
    expect(loadVideosMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the form with the group name and preselected users and videos', () => {
    selectedGroup.value = group;
    users.value = [
      { id: 2, name: 'bob' },
      { id: 3, name: 'alice' },
    ];
    videos.value = [
      { id: 5, title: 'Clip' },
      { id: 6, title: 'Other' },
    ];

    const { container } = render(h(AdminGroupSettings, { groupId: '1' }));

    expect(loadGroupMock).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('Name')).toHaveValue('Team');

    const userSelect = container.querySelector('select[name="user-ids"]');
    const videoSelect = container.querySelector('select[name="video-ids"]');
    expect(Array.from(userSelect.options).map((o) => o.textContent)).toEqual(['bob', 'alice']);
    expect(Array.from(videoSelect.options).map((o) => o.textContent)).toEqual(['Clip', 'Other']);
    expect(Array.from(userSelect.selectedOptions).map((o) => o.value)).toEqual(['2']);
    expect(Array.from(videoSelect.selectedOptions).map((o) => o.value)).toEqual(['5']);
    // preselected values are shown as removable tags instead of the placeholder
    expect(screen.getByLabelText('Remove bob')).toBeInTheDocument();
    expect(screen.getByLabelText('Remove Clip')).toBeInTheDocument();
    expect(screen.queryByText('Add users to group (optional)')).not.toBeInTheDocument();
  });

  it('renders the form for a group without users nor videos', () => {
    selectedGroup.value = { id: 1, name: 'Empty' };
    users.value = [{ id: 2, name: 'bob' }];
    videos.value = [{ id: 5, title: 'Clip' }];

    const { container } = render(h(AdminGroupSettings, { groupId: '1' }));

    expect(screen.getByPlaceholderText('Name')).toHaveValue('Empty');
    expect(Array.from(container.querySelector('select[name="user-ids"]').selectedOptions)).toEqual([]);
    expect(Array.from(container.querySelector('select[name="video-ids"]').selectedOptions)).toEqual([]);
    // no preselected values: the placeholders stay visible
    expect(screen.getByText('Add users to group (optional)')).toBeInTheDocument();
    expect(screen.getByText('Add videos to group (optional)')).toBeInTheDocument();
  });

  it('does not render the selects when there are no users or videos', () => {
    selectedGroup.value = group;
    users.value = [];
    videos.value = [];

    render(h(AdminGroupSettings, { groupId: '1' }));

    expect(screen.queryByText('Add users to group (optional)')).not.toBeInTheDocument();
    expect(screen.queryByText('Add videos to group (optional)')).not.toBeInTheDocument();
  });

  it('updates the group with the same name and routes to the group list', async () => {
    selectedGroup.value = group;
    users.value = [
      { id: 2, name: 'bob' },
      { id: 3, name: 'alice' },
    ];
    videos.value = [{ id: 5, title: 'Clip' }];
    confirmMock.mockResolvedValue(true);
    adminUpdateGroupMock.mockResolvedValue({ status: 204 });

    render(h(AdminGroupSettings, { groupId: '1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update Team group?');
    });
    await waitFor(() => {
      expect(adminUpdateGroupMock).toHaveBeenCalledWith(1, 'Team', ['2'], ['5']);
    });
    expect(invalidateAdminListsMock).toHaveBeenCalled();
    expect(routeMock).toHaveBeenCalledWith('/admin/group-list');
  });

  it('asks a different confirmation when the name changes', async () => {
    selectedGroup.value = group;
    users.value = [];
    videos.value = [];
    confirmMock.mockResolvedValue(true);
    adminUpdateGroupMock.mockResolvedValue({ status: 204 });

    render(h(AdminGroupSettings, { groupId: '1' }));

    fireEvent.input(screen.getByPlaceholderText('Name'), { target: { value: 'NewName' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Update Team group name to NewName?');
    });
    await waitFor(() => {
      expect(adminUpdateGroupMock).toHaveBeenCalledWith(1, 'NewName', [], []);
    });
  });

  it('does not call the API when the confirmation is cancelled', async () => {
    selectedGroup.value = group;
    users.value = [];
    videos.value = [];
    confirmMock.mockResolvedValue(false);

    render(h(AdminGroupSettings, { groupId: '1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalled();
    });
    expect(adminUpdateGroupMock).not.toHaveBeenCalled();
    expect(routeMock).not.toHaveBeenCalled();
  });

  it('rejects a name with special characters before calling the API', async () => {
    selectedGroup.value = group;
    users.value = [];
    videos.value = [];

    render(h(AdminGroupSettings, { groupId: '1' }));

    fireEvent.input(screen.getByPlaceholderText('Name'), { target: { value: 'bad#name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(adminUpdateGroupMock).not.toHaveBeenCalled();
  });
});
