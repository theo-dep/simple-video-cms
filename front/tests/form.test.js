import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';

import { Form } from '../component/Form.js';

describe('Form', () => {
  it('renders title and children', () => {
    render(
      h(Form, {
        title: 'My Form',
        buttonTitle: 'Submit',
        onSubmitAction: vi.fn(),
        children: h('input', { name: 'test', placeholder: 'Enter text' }),
      })
    );

    expect(screen.getByRole('heading', { name: 'My Form' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter text')).toBeInTheDocument();
  });

  it('shows success message after successful submit', async () => {
    const onSubmit = vi.fn().mockResolvedValue();

    render(h(Form, { title: 'Test', buttonTitle: 'Go', successMessage: 'Done!', onSubmitAction: onSubmit }));

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));

    await screen.findByText('Done!');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows error message when submit throws', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('Something failed'));

    render(h(Form, { title: 'Test', buttonTitle: 'Go', onSubmitAction: onSubmit }));

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));

    await screen.findByText('Something failed');
  });

  it('shows fallback error message when error has no message', async () => {
    const onSubmit = vi.fn().mockRejectedValue({});

    render(h(Form, { title: 'Test', buttonTitle: 'Go', onSubmitAction: onSubmit }));

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));

    await screen.findByText('Unknown error');
  });

  it('shows loading state during submit', async () => {
    let resolveSubmit;
    const onSubmit = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );

    render(h(Form, { title: 'Test', buttonTitle: 'Go', onSubmitAction: onSubmit }));

    const button = screen.getByRole('button', { name: 'Go' });
    fireEvent.click(button);

    // Button should be disabled during loading
    await waitFor(() => {
      expect(screen.getByRole('button')).toBeDisabled();
    });

    resolveSubmit();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Go' })).not.toBeDisabled();
    });
  });

  it('does not show alert initially', () => {
    render(h(Form, { title: 'Test', buttonTitle: 'Go', onSubmitAction: vi.fn() }));

    // No alert should be visible
    expect(screen.queryByText('Done!')).not.toBeInTheDocument();
  });

  it('clears previous alert on new submit', async () => {
    let callCount = 0;
    const onSubmit = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) throw new Error('First error');
      return Promise.resolve();
    });

    render(h(Form, { title: 'Test', buttonTitle: 'Go', successMessage: 'OK', onSubmitAction: onSubmit }));

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await screen.findByText('First error');

    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await screen.findByText('OK');
    expect(screen.queryByText('First error')).not.toBeInTheDocument();
  });
});
