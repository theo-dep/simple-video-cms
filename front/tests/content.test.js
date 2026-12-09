import { render } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { Content } from '../component/Content.js';

describe('Content', () => {
  it('renders children in a content div without extra class by default', () => {
    const { container } = render(h(Content, {}, h('p', null, 'hello')));

    const div = container.querySelector('div.content');
    expect(div).toBeInTheDocument();
    expect(div).toHaveTextContent('hello');
    expect(div.className).toBe('content');
  });

  it('appends a custom class', () => {
    const { container } = render(h(Content, { class: 'wide' }, 'text'));

    expect(container.querySelector('div.content')).toHaveClass('content wide');
  });

  it('forwards extra props to the div', () => {
    const { container } = render(h(Content, { id: 'main' }, 'text'));

    expect(container.querySelector('div.content')).toHaveAttribute('id', 'main');
  });
});
