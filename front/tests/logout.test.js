import { render, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const logoutMock = vi.fn();
const disableVideoCachingMock = vi.fn();

vi.mock('preact-iso', () => ({
  useLocation: () => ({ route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    logout: (...args) => logoutMock(...args),
  },
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: 1 },
    name: { value: 'alice' },
    isLogged: { value: true },
    isAdmin: { value: true },
    videos: { value: [{ id: 5 }] },
  },
  refreshRequested: { value: false },
}));

vi.mock('../store/cache.js', () => ({
  disableVideoCaching: (...args) => disableVideoCachingMock(...args),
}));

import Logout from '../pages/Logout.js';
import { user, refreshRequested } from '../store/auth.js';

describe('Logout page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    logoutMock.mockReset();
    disableVideoCachingMock.mockReset();
    user.id.value = 1;
    user.name.value = 'alice';
    user.isLogged.value = true;
    user.isAdmin.value = true;
    user.videos.value = [{ id: 5 }];
    refreshRequested.value = false;
  });

  it('logs out, clears the user and routes home', async () => {
    logoutMock.mockResolvedValue({ status: 204 });

    const { container } = render(h(Logout, {}));

    expect(container.innerHTML).toBe('');
    await waitFor(() => {
      expect(logoutMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(routeMock).toHaveBeenCalledWith('/');
    });

    expect(user.videos.value).toEqual([]);
    expect(user.isLogged.value).toBe(false);
    expect(user.isAdmin.value).toBe(false);
    expect(user.name.value).toBe('');
    expect(user.id.value).toBeNull();
    expect(disableVideoCachingMock).toHaveBeenCalled();
    expect(refreshRequested.value).toBe(true);
  });
});
