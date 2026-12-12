import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();

vi.mock('preact-iso', () => ({
  useLocation: () => ({ route: routeMock }),
}));

// Use the real env store — setup.js sets window.__ENV__.websiteName = 'Simple Video CMS'
// No mock needed for env.js

import { UserNav, AdminNav } from '../component/HeaderNav.js';

// Mock auth store with controllable signals
const authState = vi.hoisted(() => ({
  isLogged: { value: false },
  isAdmin: { value: false },
}));

vi.mock('../store/auth.js', () => ({
  user: {
    id: { value: null },
    name: { value: '' },
    isLogged: authState.isLogged,
    isAdmin: authState.isAdmin,
    videos: { value: [] },
  },
}));

beforeEach(() => {
  routeMock.mockReset();
  authState.isLogged.value = false;
  authState.isAdmin.value = false;
  // Reset location pathname
  window.history.replaceState({}, '', '/');
});

describe('UserNav', () => {
  it('shows website name', () => {
    render(h(UserNav));
    expect(screen.getByText('Simple Video CMS')).toBeInTheDocument();
  });

  it('shows Login link when not logged in', () => {
    render(h(UserNav));
    expect(screen.getByText('Login')).toBeInTheDocument();
    expect(screen.queryByText('Admin')).not.toBeInTheDocument();
    expect(screen.queryByText('Bookmarks')).not.toBeInTheDocument();
  });

  it('clicking Login routes to /login', () => {
    render(h(UserNav));
    fireEvent.click(screen.getByText('Login'));
    expect(routeMock).toHaveBeenCalledWith('/login');
  });

  it('shows user menu when logged in (non-admin)', () => {
    authState.isLogged.value = true;

    render(h(UserNav));

    expect(screen.getByText('Bookmarks')).toBeInTheDocument();
    expect(screen.getByText('Downloads')).toBeInTheDocument();
    expect(screen.getByText('Account')).toBeInTheDocument();
    expect(screen.getByText('Logout')).toBeInTheDocument();
    expect(screen.queryByText('Admin')).not.toBeInTheDocument();
  });

  it('shows Admin link when logged in as admin', () => {
    authState.isLogged.value = true;
    authState.isAdmin.value = true;

    render(h(UserNav));

    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.getByText('Bookmarks')).toBeInTheDocument();
  });

  it('highlights the current page in the menu', () => {
    authState.isLogged.value = true;
    window.history.replaceState({}, '', '/bookmarks');

    render(h(UserNav));

    const bookmarksLink = screen.getByText('Bookmarks');
    expect(bookmarksLink).toHaveClass('menu-selected');
  });

  it('toggles burger menu', () => {
    render(h(UserNav));

    const burger = screen.getByLabelText('Toggle menu');
    expect(burger).not.toHaveClass('is-active');

    fireEvent.click(burger);
    expect(burger).toHaveClass('is-active');

    fireEvent.click(burger);
    expect(burger).not.toHaveClass('is-active');
  });

  it('closes burger menu on resize event', () => {
    render(h(UserNav));

    const burger = screen.getByLabelText('Toggle menu');
    fireEvent.click(burger);
    expect(burger).toHaveClass('is-active');

    fireEvent(window, new Event('resize'));
    expect(burger).not.toHaveClass('is-active');
  });

  it('closes burger menu on orientationchange event', () => {
    render(h(UserNav));

    const burger = screen.getByLabelText('Toggle menu');
    fireEvent.click(burger);
    expect(burger).toHaveClass('is-active');

    fireEvent(window, new Event('orientationchange'));
    expect(burger).not.toHaveClass('is-active');
  });

  it('closes burger menu when clicking the menu wrapper', () => {
    const { container } = render(h(UserNav));

    const burger = screen.getByLabelText('Toggle menu');
    fireEvent.click(burger);
    expect(burger).toHaveClass('is-active');

    const wrapper = container.querySelector('.header-menu-wrapper');
    fireEvent.click(wrapper);
    expect(burger).not.toHaveClass('is-active');
  });
});

describe('AdminNav', () => {
  it('shows website name', () => {
    render(h(AdminNav));
    expect(screen.getByText('Simple Video CMS')).toBeInTheDocument();
  });

  it('shows all admin menu items', () => {
    render(h(AdminNav));

    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.getByText('Video List')).toBeInTheDocument();
    expect(screen.getByText('Admin List')).toBeInTheDocument();
    expect(screen.getByText('User List')).toBeInTheDocument();
    expect(screen.getByText('Group List')).toBeInTheDocument();
    expect(screen.getByText('Logout')).toBeInTheDocument();
  });

  it('menu items have correct hrefs', () => {
    render(h(AdminNav));

    expect(screen.getByText('Video List')).toHaveAttribute('href', '/admin/video-list');
    expect(screen.getByText('Admin List')).toHaveAttribute('href', '/admin/admin-list');
    expect(screen.getByText('User List')).toHaveAttribute('href', '/admin/user-list');
    expect(screen.getByText('Group List')).toHaveAttribute('href', '/admin/group-list');
  });

  it('toggles burger menu', () => {
    render(h(AdminNav));

    const burger = screen.getByLabelText('Toggle menu');
    fireEvent.click(burger);
    expect(burger).toHaveClass('is-active');
  });

  it('closes burger menu when clicking the menu wrapper', () => {
    const { container } = render(h(AdminNav));

    const burger = screen.getByLabelText('Toggle menu');
    fireEvent.click(burger);
    expect(burger).toHaveClass('is-active');

    const wrapper = container.querySelector('.header-menu-wrapper');
    fireEvent.click(wrapper);
    expect(burger).not.toHaveClass('is-active');
  });
});
