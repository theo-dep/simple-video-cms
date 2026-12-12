import { render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { Loader } from '../component/Loader.js';

describe('Loader', () => {
  it('renders with role status', () => {
    render(h(Loader));
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('has aria-label Loading', () => {
    render(h(Loader));
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Loading');
  });

  it('copies innerHTML from loader-template element', () => {
    // Create a template element in the DOM
    const template = document.createElement('div');
    template.id = 'loader-template';
    template.innerHTML = '<svg class="spinner"></svg>';
    document.body.appendChild(template);

    render(h(Loader));

    const loader = screen.getByRole('status');
    expect(loader.innerHTML).toContain('spinner');

    document.body.removeChild(template);
  });

  it('renders empty when no loader-template exists', () => {
    render(h(Loader));
    const loader = screen.getByRole('status');
    expect(loader.innerHTML).toBe('');
  });
});
