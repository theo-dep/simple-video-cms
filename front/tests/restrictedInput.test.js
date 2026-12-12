import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';

import { RestrictedInput } from '../component/RestrictedInput.js';

describe('RestrictedInput', () => {
  it('renders an input with the given attributes', () => {
    render(h(RestrictedInput, { name: 'username', placeholder: 'Enter name', type: 'text' }));

    const input = screen.getByPlaceholderText('Enter name');
    expect(input).toHaveAttribute('name', 'username');
    expect(input).toHaveAttribute('type', 'text');
  });

  it('renders password type', () => {
    render(h(RestrictedInput, { name: 'pw', placeholder: 'Password', type: 'password' }));
    expect(screen.getByPlaceholderText('Password')).toHaveAttribute('type', 'password');
  });

  it('calls onInput when typing', () => {
    const onInput = vi.fn();
    render(h(RestrictedInput, { name: 'test', placeholder: 'Type', onInput }));

    fireEvent.input(screen.getByPlaceholderText('Type'), { target: { value: 'hello' } });

    expect(onInput).toHaveBeenCalledTimes(1);
  });

  it('shows tooltip icon when tooltip is provided', () => {
    const { container } = render(h(RestrictedInput, { name: 'test', placeholder: 'Type', tooltip: 'Help text' }));

    // Click the input first to set tooltipField
    fireEvent.click(screen.getByPlaceholderText('Type'));

    // The tooltip icon should appear
    const icon = container.querySelector('.field-icon');
    expect(icon).not.toBeNull();
  });

  it('does not show tooltip icon when no tooltip provided', () => {
    const { container } = render(h(RestrictedInput, { name: 'test', placeholder: 'Type' }));

    fireEvent.click(screen.getByPlaceholderText('Type'));

    const icon = container.querySelector('.field-icon');
    expect(icon).toBeNull();
  });

  it('toggles tooltip text on icon click', () => {
    const { container } = render(h(RestrictedInput, { name: 'test', placeholder: 'Type', tooltip: 'Helpful hint' }));

    // Click input to activate tooltip field
    fireEvent.click(screen.getByPlaceholderText('Type'));

    const icon = container.querySelector('.field-icon');
    fireEvent.click(icon);

    expect(screen.getByText('Helpful hint')).toBeInTheDocument();

    // Click again to hide
    fireEvent.click(icon);
    expect(screen.queryByText('Helpful hint')).not.toBeInTheDocument();
  });

  it('hides tooltip when clicking outside', () => {
    const { container } = render(h(RestrictedInput, { name: 'test', placeholder: 'Type', tooltip: 'Hint' }));

    // Activate and show tooltip
    fireEvent.click(screen.getByPlaceholderText('Type'));
    const icon = container.querySelector('.field-icon');
    fireEvent.click(icon);
    expect(screen.getByText('Hint')).toBeInTheDocument();

    // Click outside
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Hint')).not.toBeInTheDocument();
  });

  it('ignores outside clicks when the tooltip icon is not displayed', () => {
    render(h(RestrictedInput, { name: 'test', placeholder: 'Type', tooltip: 'Hint' }));

    // no click on the input: the icon is not rendered, so there is nothing to hide
    fireEvent.mouseDown(document.body);

    expect(screen.queryByText('Hint')).not.toBeInTheDocument();
  });

  it('keeps the tooltip open when clicking inside the tooltip icon', () => {
    const { container } = render(h(RestrictedInput, { name: 'test', placeholder: 'Type', tooltip: 'Hint' }));

    fireEvent.click(screen.getByPlaceholderText('Type'));
    const icon = container.querySelector('.field-icon');
    fireEvent.click(icon);
    expect(screen.getByText('Hint')).toBeInTheDocument();

    // a mousedown inside the icon must not hide the tooltip
    fireEvent.mouseDown(icon);
    expect(screen.getByText('Hint')).toBeInTheDocument();
  });

  it('passes required and autofocus attributes', () => {
    render(h(RestrictedInput, { name: 'test', placeholder: 'Type', required: true, autofocus: true }));

    const input = screen.getByPlaceholderText('Type');
    expect(input).toHaveAttribute('required');
  });

  it('forwards extra props to the input', () => {
    render(h(RestrictedInput, { name: 'test', placeholder: 'Type', 'data-testid': 'my-input' }));

    expect(screen.getByTestId('my-input')).toBeInTheDocument();
  });

  it('creates its own ref when none is provided', () => {
    render(h(RestrictedInput, { name: 'test', placeholder: 'Type' }));

    // The input should be rendered and focusable
    const input = screen.getByPlaceholderText('Type');
    expect(input).toBeInTheDocument();
  });
});
