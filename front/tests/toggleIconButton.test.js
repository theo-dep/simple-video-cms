import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';

import { ToggleIconButton } from '../component/ToggleIconButton.js';

describe('ToggleIconButton', () => {
  it('renders inactive state', () => {
    const { container } = render(
      h(ToggleIconButton, {
        isActive: false,
        onClick: vi.fn(),
        activeIcon: 'star-fill',
        inactiveIcon: 'star',
        activeTitle: 'Remove',
        inactiveTitle: 'Add',
      })
    );

    const btn = container.querySelector('.toggle-button');
    expect(btn).not.toHaveClass('is-active');
    expect(btn).toHaveAttribute('title', 'Add');
    expect(container.querySelector('.bi-star')).toBeInTheDocument();
  });

  it('renders active state', () => {
    const { container } = render(
      h(ToggleIconButton, {
        isActive: true,
        onClick: vi.fn(),
        activeIcon: 'star-fill',
        inactiveIcon: 'star',
        activeTitle: 'Remove',
        inactiveTitle: 'Add',
      })
    );

    const btn = container.querySelector('.toggle-button');
    expect(btn).toHaveClass('is-active');
    expect(btn).toHaveAttribute('title', 'Remove');
    expect(container.querySelector('.bi-star-fill')).toBeInTheDocument();
  });

  it('calls onClick when clicked', () => {
    const onClick = vi.fn();
    const { container } = render(
      h(ToggleIconButton, { isActive: false, onClick, activeIcon: 'a', inactiveIcon: 'b', activeTitle: 'A', inactiveTitle: 'B' })
    );

    fireEvent.click(container.querySelector('.toggle-button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows loading spinner when loading', () => {
    const { container } = render(
      h(ToggleIconButton, {
        isActive: false,
        onClick: vi.fn(),
        activeIcon: 'a',
        inactiveIcon: 'b',
        activeTitle: 'A',
        inactiveTitle: 'B',
        loading: true,
      })
    );

    expect(container.querySelector('.toggle-button')).toHaveClass('is-loading');
    expect(container.querySelector('.bi-three-dots')).toBeInTheDocument();
  });

  it('shows error state with tooltip', () => {
    const { container } = render(
      h(ToggleIconButton, {
        isActive: false,
        onClick: vi.fn(),
        activeIcon: 'a',
        inactiveIcon: 'b',
        activeTitle: 'A',
        inactiveTitle: 'B',
        error: 'Something went wrong',
      })
    );

    const btn = container.querySelector('.toggle-button');
    expect(btn).toHaveClass('has-error');
    expect(btn).toHaveAttribute('title', 'Something went wrong');
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    const { container } = render(
      h(ToggleIconButton, {
        isActive: false,
        onClick: vi.fn(),
        activeIcon: 'a',
        inactiveIcon: 'b',
        activeTitle: 'A',
        inactiveTitle: 'B',
        className: 'my-custom-class',
      })
    );

    expect(container.querySelector('.toggle-button')).toHaveClass('my-custom-class');
  });

  it('passes location attribute', () => {
    const { container } = render(
      h(ToggleIconButton, {
        isActive: false,
        onClick: vi.fn(),
        activeIcon: 'a',
        inactiveIcon: 'b',
        activeTitle: 'A',
        inactiveTitle: 'B',
        location: 'header',
      })
    );

    expect(container.querySelector('.toggle-button')).toHaveAttribute('location', 'header');
  });
});
