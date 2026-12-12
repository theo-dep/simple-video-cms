import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';

import { SubmitButton } from '../component/SubmitButton.js';

describe('SubmitButton', () => {
  it('renders the label and submits the parent form on click', () => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    render(h('form', { onSubmit }, h(SubmitButton, { label: 'Save' })));

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows a spinner and is disabled while loading', () => {
    render(h(SubmitButton, { label: 'Save', loading: true }));

    const button = screen.getByRole('button');
    expect(button).toBeDisabled();
    expect(button).toHaveClass('button-spinner');
    expect(screen.queryByText('Save')).not.toBeInTheDocument();
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('uses a custom id', () => {
    render(h(SubmitButton, { label: 'Go', id: 'go-btn' }));

    expect(screen.getByRole('button', { name: 'Go' })).toHaveAttribute('id', 'go-btn');
  });

  it('does nothing when not inside a form', () => {
    render(h(SubmitButton, { label: 'Save' }));

    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Save' }))).not.toThrow();
  });
});
