import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { Dropdown } from '../component/DropDown.js';

describe('Dropdown', () => {
  const liElements = h('li', {}, 'Item 1');

  it('renders the title', () => {
    render(h(Dropdown, { title: 'My Dropdown', liElements }));
    expect(screen.getByText('My Dropdown')).toBeInTheDocument();
  });

  it('is open by default', () => {
    render(h(Dropdown, { title: 'Open', liElements }));
    expect(screen.getByText('Item 1')).toBeInTheDocument();
  });

  it('can start closed', () => {
    render(h(Dropdown, { title: 'Closed', open: false, liElements }));
    expect(screen.queryByText('Item 1')).not.toBeInTheDocument();
  });

  it('toggles open/close on click', () => {
    render(h(Dropdown, { title: 'Toggle', liElements }));

    // Initially open
    expect(screen.getByText('Item 1')).toBeInTheDocument();

    // Click to close
    fireEvent.click(screen.getByText('Toggle'));
    expect(screen.queryByText('Item 1')).not.toBeInTheDocument();

    // Click to open again
    fireEvent.click(screen.getByText('Toggle'));
    expect(screen.getByText('Item 1')).toBeInTheDocument();
  });

  it('renders multiple li elements', () => {
    const items = [h('li', { key: '1' }, 'First'), h('li', { key: '2' }, 'Second'), h('li', { key: '3' }, 'Third')];
    render(h(Dropdown, { title: 'Multi', liElements: items }));

    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
    expect(screen.getByText('Third')).toBeInTheDocument();
  });
});
