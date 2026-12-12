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
  useLocation: () => ({ url: '/admin', route: routeMock }),
}));

vi.mock('../store/auth.js', () => ({
  user: {
    isLogged: { value: true },
    isAdmin: { value: true },
  },
}));

import { adminLazy, adminLazyNamed } from '../utils/adminLazy.js';
import { user } from '../store/auth.js';

const InnerStub = (props) => h('div', null, `inner:${props.marker ?? 'none'}`);

describe('adminLazy', () => {
  beforeEach(() => {
    routeMock.mockReset();
    lazyLoaders.list = [];
    user.isAdmin.value = true;
  });

  it('redirects non-admin users to /403 and renders nothing', async () => {
    user.isAdmin.value = false;

    adminLazy(() => Promise.resolve({ default: InnerStub }));

    expect(lazyLoaders.list).toHaveLength(1);
    const mod = await lazyLoaders.list[0]();
    const { container } = render(h(mod.default, { marker: 'x' }));

    expect(container.innerHTML).toBe('');
    expect(routeMock).toHaveBeenCalledWith('/403');
  });

  it('renders the lazily imported page for admins and forwards the props', async () => {
    adminLazy(() => Promise.resolve({ default: InnerStub }));

    const mod = await lazyLoaders.list[0]();
    const { container } = render(h(mod.default, { marker: 'hello' }));

    expect(container.textContent).toBe('inner:hello');
    expect(routeMock).not.toHaveBeenCalled();
  });

  it('adminLazyNamed resolves the named export instead of the default one', async () => {
    const pageModule = {
      default: () => h('div', null, 'default-export'),
      AdminNewUser: InnerStub,
    };

    adminLazyNamed(() => Promise.resolve(pageModule), 'AdminNewUser');

    const mod = await lazyLoaders.list[0]();
    const { container } = render(h(mod.default, { marker: 'named' }));

    expect(container.textContent).toBe('inner:named');
  });

  it('adminLazyNamed also guards the named export', async () => {
    user.isAdmin.value = false;
    const pageModule = {
      default: () => h('div', null, 'default-export'),
      AdminNewAdmin: InnerStub,
    };

    adminLazyNamed(() => Promise.resolve(pageModule), 'AdminNewAdmin');

    const mod = await lazyLoaders.list[0]();
    const { container } = render(h(mod.default, { marker: 'named' }));

    expect(container.innerHTML).toBe('');
    expect(routeMock).toHaveBeenCalledWith('/403');
  });
});
