import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { Alert } from '../component/Alert.js';

describe('Alert', () => {
  it('renders the message', () => {
    render(h(Alert, { message: 'Something went wrong' }));

    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('renders nothing without a message', () => {
    const { container } = render(h(Alert, { message: '' }));

    expect(container.innerHTML).toBe('');
  });

  it('hides when clicked', () => {
    render(h(Alert, { message: 'Click me away' }));

    fireEvent.click(screen.getByText('Click me away'));

    expect(screen.queryByText('Click me away')).not.toBeInTheDocument();
  });

  it('shows again when the message changes after being closed', () => {
    const { rerender } = render(h(Alert, { message: 'First' }));
    fireEvent.click(screen.getByText('First'));
    expect(screen.queryByText('First')).not.toBeInTheDocument();

    rerender(h(Alert, { message: 'Second' }));

    expect(screen.getByText('Second')).toBeInTheDocument();
  });
});
