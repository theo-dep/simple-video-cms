import { render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const useTitleMock = vi.fn();

vi.mock('preact-iso', () => ({
  useLocation: () => ({ route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: (...args) => useTitleMock(...args),
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: null },
    name: { value: '' },
    isLogged: { value: false },
    isAdmin: { value: false },
    videos: { value: [] },
  },
}));

import Forbidden from '../pages/Forbidden.js';

describe('Forbidden page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    useTitleMock.mockReset();
  });

  it('sets the page title', () => {
    render(h(Forbidden, {}));

    expect(useTitleMock).toHaveBeenCalledWith('Forbidden');
  });

  it('shows the 403 message and a link back home', () => {
    render(h(Forbidden, {}));

    expect(screen.getByRole('heading', { name: 'ERROR 403' })).toBeInTheDocument();
    expect(screen.getByText('Sorry! The page you are looking for is forbidden')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'BACK TO HOME' })).toHaveAttribute('href', '/');
  });
});
