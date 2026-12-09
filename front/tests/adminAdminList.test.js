import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const confirmMock = vi.fn();
const loadAdminsMock = vi.hoisted(() => vi.fn());
const invalidateAdminsMock = vi.hoisted(() => vi.fn());
const apiMocks = vi.hoisted(() => ({
  adminDeactivateUser: vi.fn(),
  adminResetUserPassword: vi.fn(),
  adminDeleteUser: vi.fn(),
}));

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/admin-list', query: {}, route: routeMock }),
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
  selectedAdmin: { value: null },
  admins: { value: null },
  loadAdmins: loadAdminsMock,
  invalidateAdmins: invalidateAdminsMock,
}));

import AdminAdminList from '../pages/AdminAdminList.js';
import { selectedAdmin, admins } from '../store/admin.js';

const adminList = [
  { id: 1, name: 'root', isSuperAdmin: true, isDeactivated: false, isLoggedOnce: true },
  { id: 2, name: 'bob', isSuperAdmin: false, isDeactivated: true, isLoggedOnce: false },
  { id: 3, name: 'carol', isSuperAdmin: false, isDeactivated: false, isLoggedOnce: true },
];

describe('AdminAdminList page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    confirmMock.mockReset();
    loadAdminsMock.mockReset();
    invalidateAdminsMock.mockReset();
    Object.values(apiMocks).forEach((m) => m.mockReset());
    selectedAdmin.value = null;
    admins.value = null;
  });

  it('loads the admins and shows a loader while they are missing', () => {
    render(h(AdminAdminList, {}));

    expect(loadAdminsMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the admin rows sorted by name with the deactivated badge', () => {
    admins.value = adminList;

    const { container } = render(h(AdminAdminList, {}));

    expect(loadAdminsMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'List of administrators' })).toBeInTheDocument();
    expect(screen.getByText('bob')).toBeInTheDocument();
    expect(screen.getByText('carol')).toBeInTheDocument();
    expect(screen.getByText('root')).toBeInTheDocument();
    expect(screen.getByText('Deactivated')).toBeInTheDocument();
    // sorted ascending by name: bob, carol, root
    const rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('bob');
    expect(rows[1]).toHaveTextContent('carol');
    expect(rows[2]).toHaveTextContent('root');
  });

  it('sorts the rows by status when the Status header is clicked', () => {
    admins.value = [
      { id: 1, name: 'alice', isSuperAdmin: false, isDeactivated: false, isLoggedOnce: false },
      { id: 2, name: 'bob', isSuperAdmin: false, isDeactivated: true, isLoggedOnce: false },
    ];

    const { container } = render(h(AdminAdminList, {}));

    // initial sort: username ascending
    let rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('alice');
    expect(rows[1]).toHaveTextContent('bob');

    fireEvent.click(screen.getByText('Status'));

    // status descending: the deactivated admin comes first
    rows = container.querySelectorAll('.list-row');
    expect(rows[0]).toHaveTextContent('bob');
    expect(rows[1]).toHaveTextContent('alice');
  });

  it('does not expand the super admin row', () => {
    admins.value = adminList;

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('root'));

    expect(screen.queryByText('Update')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('expands a row and routes to the admin settings on update', () => {
    admins.value = adminList;

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    fireEvent.click(screen.getByText('Update'));

    expect(selectedAdmin.value).toEqual(adminList[2]);
    expect(routeMock).toHaveBeenCalledWith('/admin/admin-settings/3');
  });

  it('offers reset password only for admins who logged in once', () => {
    admins.value = adminList;

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    expect(screen.getByText('Reset password')).toBeInTheDocument();

    fireEvent.click(screen.getByText('bob'));
    const bobRow = screen.getByText('bob').closest('.list-row');
    expect(within(bobRow).queryByText('Reset password')).not.toBeInTheDocument();
    expect(within(bobRow).getByText('Activate')).toBeInTheDocument();
  });

  it('shows Activate for a deactivated admin and deactivates on confirm', async () => {
    admins.value = adminList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminDeactivateUser.mockResolvedValue({ status: 204 });

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('bob'));
    fireEvent.click(screen.getByText('Activate'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Activate bob?');
    });
    await waitFor(() => {
      expect(apiMocks.adminDeactivateUser).toHaveBeenCalledWith(2, false);
    });
    expect(loadAdminsMock).toHaveBeenCalled();
  });

  it('shows Deactivate for an active admin', () => {
    admins.value = adminList;

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    expect(screen.getByText('Deactivate')).toBeInTheDocument();
  });

  it('does nothing when the deactivate confirmation is cancelled', async () => {
    admins.value = adminList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    fireEvent.click(screen.getByText('Deactivate'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Deactivate carol?');
    });
    expect(apiMocks.adminDeactivateUser).not.toHaveBeenCalled();
    expect(loadAdminsMock).not.toHaveBeenCalled();
  });

  it('resets the password on confirm', async () => {
    admins.value = adminList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminResetUserPassword.mockResolvedValue({ status: 204 });

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    fireEvent.click(screen.getByText('Reset password'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Reset carol password?');
    });
    await waitFor(() => {
      expect(apiMocks.adminResetUserPassword).toHaveBeenCalledWith(3);
    });
    expect(loadAdminsMock).toHaveBeenCalled();
  });

  it('does not reset the password when the confirmation is cancelled', async () => {
    admins.value = adminList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    fireEvent.click(screen.getByText('Reset password'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Reset carol password?');
    });
    expect(apiMocks.adminResetUserPassword).not.toHaveBeenCalled();
    expect(loadAdminsMock).not.toHaveBeenCalled();
  });

  it('does not delete the admin when the confirmation is cancelled', async () => {
    admins.value = adminList;
    confirmMock.mockResolvedValue(false);

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete carol?');
    });
    expect(apiMocks.adminDeleteUser).not.toHaveBeenCalled();
    expect(invalidateAdminsMock).not.toHaveBeenCalled();
    expect(loadAdminsMock).not.toHaveBeenCalled();
  });

  it('deletes an admin on confirm and invalidates the list', async () => {
    admins.value = adminList;
    confirmMock.mockResolvedValue(true);
    apiMocks.adminDeleteUser.mockResolvedValue({ status: 204 });

    render(h(AdminAdminList, {}));

    fireEvent.click(screen.getByText('carol'));
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledWith('Delete carol?');
    });
    await waitFor(() => {
      expect(apiMocks.adminDeleteUser).toHaveBeenCalledWith(3);
    });
    expect(invalidateAdminsMock).toHaveBeenCalled();
    expect(loadAdminsMock).toHaveBeenCalled();
  });
});
