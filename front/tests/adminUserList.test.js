import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const loadUsersMock = vi.hoisted(() => vi.fn());
const invalidateUsersMock = vi.hoisted(() => vi.fn());
const apiMocks = vi.hoisted(() => ({
  adminDeactivateUser: vi.fn(),
  adminResetUserPassword: vi.fn(),
  adminDeleteUser: vi.fn(),
}));

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/user-list', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: apiMocks,
}));

vi.mock('../component/ConfirmDialog.js', () => ({
  confirm: (...args) => confirmMock(...args),
}));

vi.mock('../store/admin.js', () => ({
  selectedUser: { value: null },
  users: { value: null },
  loadUsers: loadUsersMock,
  invalidateUsers: invalidateUsersMock,
}));

import AdminUserList from '../pages/AdminUserList.js';
import { selectedUser, users } from '../store/admin.js';

const userList = [
  { id: 1, name: 'alice', isDeactivated: false, isLoggedOnce: true, groups: [{ id: 1, name: 'Team' }], videos: [{ id: 5, title: 'Clip' }] },
  { id: 2, name: 'bob', isDeactivated: true, isLoggedOnce: false },
];

describe('AdminUserList page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadUsersMock.mockReset();
    invalidateUsersMock.mockReset();
    Object.values(apiMocks).forEach((m) => m.mockReset());
    selectedUser.value = null;
    users.value = null;
  });

  it('loads the users and shows a loader while they are missing', () => {
    render(h(AdminUserList, {}));

    expect(loadUsersMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the user rows with the deactivated badge', () => {
    users.value = userList;

    render(h(AdminUserList, {}));

    expect(loadUsersMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'List of users' })).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.getByText('bob')).toBeInTheDocument();
    expect(screen.getByText('Deactivated')).toBeInTheDocument();
  });

  it('sorts the rows by status when the Status header is clicked', () => {
    users.value = userList;

    const { container } = render(h(AdminUserList, {}));

    // initial sort: username ascending
    let rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('alice');
    expect(rows[1]).toHaveTextContent('bob');

    fireEvent.click(screen.getByText('Status'));

    // status descending: the deactivated user comes first
    rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('bob');
    expect(rows[1]).toHaveTextContent('alice');
  });

  it('shows the user groups and video rights in the expanded row', () => {
    users.value = userList;

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));

    expect(screen.getByText('Groups')).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getByText('Video Rights')).toBeInTheDocument();
    expect(screen.getByText('Clip')).toBeInTheDocument();
  });

  it('routes to the user settings on update', () => {
    users.value = userList;

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Update'));

    expect(selectedUser.value).toEqual(userList[0]);
    expect(routeMock).toHaveBeenCalledWith('/admin/user-settings/1');
  });

  it('deactivates a user on confirm', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminDeactivateUser.mockResolvedValue({ status: 204 });

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Deactivate'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Deactivate alice?');
    });
    await waitFor(() => {
      expect(apiMocks.adminDeactivateUser).toHaveBeenCalledWith(1, true);
    });
    expect(loadUsersMock).toHaveBeenCalled();
  });

  it('activates a deactivated user on confirm', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminDeactivateUser.mockResolvedValue({ status: 204 });

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('bob'));
    fireEvent.click(screen.getByText('Activate'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Activate bob?');
    });
    await waitFor(() => {
      expect(apiMocks.adminDeactivateUser).toHaveBeenCalledWith(2, false);
    });
  });

  it('does nothing when the confirmation is cancelled', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Deactivate'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Deactivate alice?');
    });
    expect(apiMocks.adminDeactivateUser).not.toHaveBeenCalled();
  });

  it('resets the password of a user who logged in once', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminResetUserPassword.mockResolvedValue({ status: 204 });

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Reset password'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Reset alice password?');
    });
    await waitFor(() => {
      expect(apiMocks.adminResetUserPassword).toHaveBeenCalledWith(1);
    });
    expect(loadUsersMock).toHaveBeenCalled();
  });

  it('offers no reset password for a user who never logged in', () => {
    users.value = userList;

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('bob'));
    const bobRow = screen.getByText('bob').closest('.list-row');
    expect(within(bobRow).queryByText('Reset password')).not.toBeInTheDocument();
  });

  it('does not reset the password when the confirmation is cancelled', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Reset password'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Reset alice password?');
    });
    expect(apiMocks.adminResetUserPassword).not.toHaveBeenCalled();
    expect(loadUsersMock).not.toHaveBeenCalled();
  });

  it('does not delete the user when the confirmation is cancelled', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete alice?');
    });
    expect(apiMocks.adminDeleteUser).not.toHaveBeenCalled();
    expect(invalidateUsersMock).not.toHaveBeenCalled();
    expect(loadUsersMock).not.toHaveBeenCalled();
  });

  it('deletes a user on confirm and invalidates the list', async () => {
    users.value = userList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminDeleteUser.mockResolvedValue({ status: 204 });

    render(h(AdminUserList, {}));

    fireEvent.click(screen.getByText('alice'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete alice?');
    });
    await waitFor(() => {
      expect(apiMocks.adminDeleteUser).toHaveBeenCalledWith(1);
    });
    expect(invalidateUsersMock).toHaveBeenCalled();
    expect(loadUsersMock).toHaveBeenCalled();
  });
});
