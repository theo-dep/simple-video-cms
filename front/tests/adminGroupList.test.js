import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const loadGroupsMock = vi.hoisted(() => vi.fn());
const invalidateGroupsMock = vi.hoisted(() => vi.fn());
const adminDeleteGroupMock = vi.hoisted(() => vi.fn());

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/group-list', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminDeleteGroup: (...args) => adminDeleteGroupMock(...args),
  },
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../store/admin.js', () => ({
  selectedGroup: { value: null },
  groups: { value: null },
  loadGroups: loadGroupsMock,
  invalidateGroups: invalidateGroupsMock,
}));

import AdminGroupList from '../pages/AdminGroupList.js';
import { selectedGroup, groups } from '../store/admin.js';

const groupList = [
  { id: 1, name: 'Team', users: [{ id: 2, name: 'bob' }], videos: [{ id: 5, title: 'Clip' }] },
  { id: 2, name: 'Empty' },
];

describe('AdminGroupList page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadGroupsMock.mockReset();
    invalidateGroupsMock.mockReset();
    adminDeleteGroupMock.mockReset();
    selectedGroup.value = null;
    groups.value = null;
  });

  it('loads the groups and shows a loader while they are missing', () => {
    render(h(AdminGroupList, {}));

    expect(loadGroupsMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the group rows', () => {
    groups.value = groupList;

    render(h(AdminGroupList, {}));

    expect(loadGroupsMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'List of groups' })).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });

  it('shows the group users and video rights in the expanded row', () => {
    groups.value = groupList;

    render(h(AdminGroupList, {}));

    fireEvent.click(screen.getByText('Team'));

    expect(screen.getByText('Users')).toBeInTheDocument();
    expect(screen.getByText('bob')).toBeInTheDocument();
    expect(screen.getByText('Video Rights')).toBeInTheDocument();
    expect(screen.getByText('Clip')).toBeInTheDocument();
  });

  it('shows no rights info for a group without users nor videos', () => {
    groups.value = groupList;

    render(h(AdminGroupList, {}));

    fireEvent.click(screen.getByText('Empty'));

    expect(screen.queryByText('Users')).not.toBeInTheDocument();
    expect(screen.queryByText('Video Rights')).not.toBeInTheDocument();
  });

  it('routes to the group settings on update', () => {
    groups.value = groupList;

    render(h(AdminGroupList, {}));

    fireEvent.click(screen.getByText('Team'));
    fireEvent.click(screen.getByText('Update'));

    expect(selectedGroup.value).toEqual(groupList[0]);
    expect(routeMock).toHaveBeenCalledWith('/admin/group-settings/1');
  });

  it('deletes a group on confirm and invalidates the list', async () => {
    groups.value = groupList;
    confirmMock.mockResolvedValue(true);
    adminDeleteGroupMock.mockResolvedValue({ status: 204 });

    render(h(AdminGroupList, {}));

    fireEvent.click(screen.getByText('Team'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete Team group?');
    });
    await waitFor(() => {
      expect(adminDeleteGroupMock).toHaveBeenCalledWith(1);
    });
    expect(invalidateGroupsMock).toHaveBeenCalled();
    expect(loadGroupsMock).toHaveBeenCalled();
  });

  it('does nothing when the delete confirmation is cancelled', async () => {
    groups.value = groupList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminGroupList, {}));

    fireEvent.click(screen.getByText('Team'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete Team group?');
    });
    expect(adminDeleteGroupMock).not.toHaveBeenCalled();
    expect(loadGroupsMock).not.toHaveBeenCalled();
  });
});
