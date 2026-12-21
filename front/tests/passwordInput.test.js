import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PasswordInput } from '../component/PasswordInput.js';

describe('PasswordInput', () => {
  let requestSubmitSpy;

  beforeEach(() => {
    vi.restoreAllMocks();
    // The component calls form.requestSubmit() directly: spy on the prototype
    requestSubmitSpy = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(() => {});
  });

  afterEach(() => {
    // Reset the visibleField signal between tests
    const input = document.querySelector('.form-password input');
    if (input) fireEvent.click(input);
  });

  it('renders a password input with placeholder', () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'Enter password' }));
    const input = screen.getByPlaceholderText('Enter password');
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('name', 'password');
    expect(input).toHaveAttribute('required');
  });

  it('updates value on input', () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');
    fireEvent.input(input, { target: { value: 'secret123' } });
    expect(input).toHaveValue('secret123');
  });

  it('shows the visibility toggle icon when input is clicked', () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');

    // No toggle icon initially
    expect(document.querySelector('.field-icon')).toBeNull();

    // Click the input to show the toggle
    fireEvent.click(input);
    expect(document.querySelector('.field-icon')).toBeInTheDocument();
  });

  it('toggles input type between password and text when clicking the eye icon', () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');

    fireEvent.click(input);
    const toggle = document.querySelector('.field-icon');
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
  });

  it('hides the password again after 5 seconds', async () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');

    fireEvent.click(input);
    const toggle = document.querySelector('.field-icon');
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');

    // Wait for the 5-second auto-hide timer
    await waitFor(
      () => {
        expect(input).toHaveAttribute('type', 'password');
      },
      { timeout: 6000, interval: 100 }
    );
  }, 10000);

  it('submits the form when Enter is pressed inside a form', () => {
    render(h('form', {}, h(PasswordInput, { name: 'password', placeholder: 'password' })));
    const input = screen.getByPlaceholderText('password');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(requestSubmitSpy).toHaveBeenCalledTimes(1);
    expect(requestSubmitSpy.mock.contexts[0]).toBe(input.closest('form'));
  });

  it('does not submit when Enter is pressed outside a form', () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(requestSubmitSpy).not.toHaveBeenCalled();
  });

  it('does not submit for non-Enter keys', () => {
    render(h('form', {}, h(PasswordInput, { name: 'password', placeholder: 'password' })));
    const input = screen.getByPlaceholderText('password');

    fireEvent.keyDown(input, { key: 'a' });
    expect(requestSubmitSpy).not.toHaveBeenCalled();
  });

  it('calls onKeydown prop when provided', () => {
    const onKeydown = vi.fn();
    render(h(PasswordInput, { name: 'password', placeholder: 'password', onKeydown }));
    const input = screen.getByPlaceholderText('password');

    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onKeydown).toHaveBeenCalledTimes(1);
  });

  it('focuses the input when autofocus is set', async () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password', autofocus: true }));
    const input = screen.getByPlaceholderText('password');

    await waitFor(() => {
      expect(document.activeElement).toBe(input);
    });
  });

  it('does not focus the input when autofocus is not set', () => {
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');
    expect(document.activeElement).not.toBe(input);
  });

  it('cancels previous auto-hide timeout when toggling visibility rapidly', () => {
    vi.useFakeTimers();
    render(h(PasswordInput, { name: 'password', placeholder: 'password' }));
    const input = screen.getByPlaceholderText('password');

    fireEvent.click(input);
    const toggle = document.querySelector('.field-icon');

    // t=0: show password (auto-hide scheduled at t=5000)
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');

    // t=2000: hide manually (auto-hide scheduled at t=7000)
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'password');

    // t=3000: show again (auto-hide scheduled at t=8000)
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');

    // t=5000: the first auto-hide fires — should NOT hide because we re-showed at t=3000
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(input).toHaveAttribute('type', 'text');

    // t=8000: the latest auto-hide fires — now it should hide
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(input).toHaveAttribute('type', 'password');

    vi.useRealTimers();
  });
});
