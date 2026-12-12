import { fireEvent, render, screen, within } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const useTitleMock = vi.fn();
const updateUsernameMock = vi.fn();
const updatePasswordMock = vi.fn();

vi.mock('preact-iso', () => ({
  useLocation: () => ({ route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: (...args) => useTitleMock(...args),
}));

vi.mock('../api.js', () => ({
  api: {
    updateUsername: (...args) => updateUsernameMock(...args),
    updatePassword: (...args) => updatePasswordMock(...args),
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
  refreshRequested: { value: false },
}));

import UserAccount from '../pages/UserAccount.js';
import { user, refreshRequested } from '../store/auth.js';

function usernameForm() {
  return screen.getByPlaceholderText('confirm password').closest('form');
}

function passwordForm() {
  return screen.getByPlaceholderText('old password').closest('form');
}

describe('UserAccount page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    useTitleMock.mockReset();
    updateUsernameMock.mockReset();
    updatePasswordMock.mockReset();
    user.name.value = 'alice';
    refreshRequested.value = false;
  });

  it('sets the page title with the user name', () => {
    render(h(UserAccount, {}));

    expect(useTitleMock).toHaveBeenCalledWith('alice Account');
  });

  it('prefills the username field with the current name', () => {
    render(h(UserAccount, {}));

    expect(screen.getByPlaceholderText('Username')).toHaveValue('alice');
  });

  it('updates the username and refreshes the user', async () => {
    updateUsernameMock.mockResolvedValue({ status: 204 });

    render(h(UserAccount, {}));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'alice2' } });
    fireEvent.input(screen.getByPlaceholderText('confirm password'), { target: { value: 'secret' } });
    fireEvent.click(within(usernameForm()).getByRole('button', { name: 'Update' }));

    await screen.findByText('Username updated!');
    expect(updateUsernameMock).toHaveBeenCalledWith('alice2', 'secret');
    expect(refreshRequested.value).toBe(true);
    // the form is reset but keeps the new username
    expect(screen.getByPlaceholderText('Username')).toHaveValue('alice2');
    expect(screen.getByPlaceholderText('confirm password')).toHaveValue('');
  });

  it('shows the API error when the username update fails', async () => {
    updateUsernameMock.mockRejectedValue(new Error('Username already taken'));

    render(h(UserAccount, {}));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'alice2' } });
    fireEvent.input(screen.getByPlaceholderText('confirm password'), { target: { value: 'secret' } });
    fireEvent.click(within(usernameForm()).getByRole('button', { name: 'Update' }));

    await screen.findByText('Username already taken');
    expect(refreshRequested.value).toBe(false);
  });

  it('rejects a username with special characters before calling the API', async () => {
    render(h(UserAccount, {}));

    fireEvent.input(screen.getByPlaceholderText('Username'), { target: { value: 'bad#name' } });
    fireEvent.input(screen.getByPlaceholderText('confirm password'), { target: { value: 'secret' } });
    fireEvent.click(within(usernameForm()).getByRole('button', { name: 'Update' }));

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(updateUsernameMock).not.toHaveBeenCalled();
  });

  it('updates the password', async () => {
    updatePasswordMock.mockResolvedValue({ status: 204 });

    render(h(UserAccount, {}));

    fireEvent.input(screen.getByPlaceholderText('old password'), { target: { value: 'old' } });
    fireEvent.input(screen.getByPlaceholderText('new password'), { target: { value: 'new-secret' } });
    fireEvent.input(screen.getByPlaceholderText('confirm new password'), { target: { value: 'new-secret' } });
    fireEvent.click(within(passwordForm()).getByRole('button', { name: 'Update' }));

    await screen.findByText('Password updated!');
    expect(updatePasswordMock).toHaveBeenCalledWith('old', 'new-secret', 'new-secret');
    expect(within(passwordForm()).getByPlaceholderText('old password')).toHaveValue('');
  });

  it('shows the API error when the password update fails', async () => {
    updatePasswordMock.mockRejectedValue(new Error('Wrong password'));

    render(h(UserAccount, {}));

    fireEvent.input(screen.getByPlaceholderText('old password'), { target: { value: 'wrong' } });
    fireEvent.input(screen.getByPlaceholderText('new password'), { target: { value: 'new-secret' } });
    fireEvent.input(screen.getByPlaceholderText('confirm new password'), { target: { value: 'new-secret' } });
    fireEvent.click(within(passwordForm()).getByRole('button', { name: 'Update' }));

    await screen.findByText('Wrong password');
    expect(updatePasswordMock).toHaveBeenCalledWith('wrong', 'new-secret', 'new-secret');
  });
});
