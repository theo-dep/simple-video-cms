import { render } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();

vi.mock('preact-iso', () => ({
  useLocation: () => ({ route: routeMock }),
}));

import { Redirect } from '../component/Redirect.js';

beforeEach(() => {
  routeMock.mockReset();
});

describe('Redirect', () => {
  it('redirects to the target path', () => {
    render(h(Redirect, { to: '/home' }));
    expect(routeMock).toHaveBeenCalledWith('/home');
  });

  it('interpolates path params from props', () => {
    render(h(Redirect, { to: '/video/:id', id: '42' }));
    expect(routeMock).toHaveBeenCalledWith('/video/42');
  });

  it('keeps the placeholder when param is missing', () => {
    render(h(Redirect, { to: '/video/:id' }));
    // The regex replaces /:id with / + (props.id || match) = / + /:id = //:id
    expect(routeMock).toHaveBeenCalledWith('/video//:id');
  });

  it('interpolates multiple params', () => {
    render(h(Redirect, { to: '/user/:userId/video/:videoId', userId: '1', videoId: '2' }));
    expect(routeMock).toHaveBeenCalledWith('/user/1/video/2');
  });

  it('renders nothing', () => {
    const { container } = render(h(Redirect, { to: '/home' }));
    expect(container.innerHTML).toBe('');
  });
});
