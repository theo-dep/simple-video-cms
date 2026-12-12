import { render } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { InfoContent } from '../component/InfoContent.js';

describe('InfoContent', () => {
  it('renders children inside an info div within a content div', () => {
    const { container } = render(h(InfoContent, {}, h('p', null, 'some info')));

    const info = container.querySelector('div.content div.info');
    expect(info).toBeInTheDocument();
    expect(info).toHaveTextContent('some info');
    expect(info.className).toBe('info');
  });

  it('appends a custom class to the info div', () => {
    const { container } = render(h(InfoContent, { class: 'highlight' }, 'text'));

    expect(container.querySelector('div.info')).toHaveClass('info highlight');
  });
});
