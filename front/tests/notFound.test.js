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

import NotFound from '../pages/NotFound.js';

describe('NotFound page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    useTitleMock.mockReset();
  });

  it('sets the page title', () => {
    render(h(NotFound, {}));

    expect(useTitleMock).toHaveBeenCalledWith('Not Found');
  });

  it('shows the 404 message and a link back home', () => {
    render(h(NotFound, {}));

    expect(screen.getByRole('heading', { name: 'ERROR 404' })).toBeInTheDocument();
    expect(screen.getByText("Sorry! The page you are looking for can't be found")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'BACK TO HOME' })).toHaveAttribute('href', '/');
  });
});
