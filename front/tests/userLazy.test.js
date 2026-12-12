import { render } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const lazyLoaders = vi.hoisted(() => ({ list: [] }));

vi.mock('preact-iso', () => ({
  lazy: (loader) => {
    lazyLoaders.list.push(loader);
    return () => null;
  },
  useLocation: () => ({ url: '/bookmarks', route: routeMock }),
}));

vi.mock('../store/auth.js', () => ({
  user: {
    isLogged: { value: true },
    isAdmin: { value: false },
  },
}));

import { userLazy } from '../utils/userLazy.js';
import { user } from '../store/auth.js';

const InnerStub = (props) => h('div', null, `inner:${props.marker ?? 'none'}`);

describe('userLazy', () => {
  beforeEach(() => {
    routeMock.mockReset();
    lazyLoaders.list = [];
    user.isLogged.value = true;
  });

  it('redirects anonymous users to /login and renders nothing', async () => {
    user.isLogged.value = false;

    userLazy(() => Promise.resolve({ default: InnerStub }));

    expect(lazyLoaders.list).toHaveLength(1);
    const mod = await lazyLoaders.list[0]();
    const { container } = render(h(mod.default, { marker: 'x' }));

    expect(container.innerHTML).toBe('');
    expect(routeMock).toHaveBeenCalledWith('/login');
  });

  it('renders the lazily imported page for logged in users and forwards the props', async () => {
    userLazy(() => Promise.resolve({ default: InnerStub }));

    const mod = await lazyLoaders.list[0]();
    const { container } = render(h(mod.default, { marker: 'hello' }));

    expect(container.textContent).toBe('inner:hello');
    expect(routeMock).not.toHaveBeenCalled();
  });
});
