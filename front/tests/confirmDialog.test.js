import { act, fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog, confirm } from '../component/ConfirmDialog.js';

afterEach(() => {
  // Clean up any pending confirm state
  act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
});

describe('confirm function', () => {
  it('returns a promise that resolves with true when confirmed', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Are you sure?');
    });

    fireEvent.click(screen.getByText('OK'));

    await expect(promise).resolves.toBe(true);
  });

  it('returns a promise that resolves with false when cancelled', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Are you sure?');
    });

    fireEvent.click(screen.getByText('Cancel'));

    await expect(promise).resolves.toBe(false);
  });

  it('uses custom button texts', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Delete?', { confirmText: 'Delete', cancelText: 'Keep' });
    });

    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.getByText('Keep')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Keep'));
    await expect(promise).resolves.toBe(false);
  });

  it('resolves previous pending confirm with false when a new one is opened', async () => {
    render(h(ConfirmDialog));

    let p1, p2;
    act(() => {
      p1 = confirm('First?');
    });
    act(() => {
      p2 = confirm('Second?');
    });

    await expect(p1).resolves.toBe(false);

    fireEvent.click(screen.getByText('OK'));
    await expect(p2).resolves.toBe(true);
  });
});

describe('ConfirmDialog component', () => {
  it('renders nothing when no confirm is pending', () => {
    const { container } = render(h(ConfirmDialog));
    expect(container.innerHTML).toBe('');
  });

  it('renders the dialog when confirm is called', () => {
    render(h(ConfirmDialog));

    act(() => {
      confirm('Test message');
    });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Test message')).toBeInTheDocument();
  });

  it('closes on Escape key', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Press escape');
    });

    fireEvent.keyDown(document, { key: 'Escape' });

    await expect(promise).resolves.toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('confirms on Enter key', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Press enter');
    });

    fireEvent.keyDown(document, { key: 'Enter' });

    await expect(promise).resolves.toBe(true);
  });

  it('closes on overlay click', async () => {
    const { container } = render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Click outside');
    });

    fireEvent.click(container.querySelector('.confirm-overlay'));

    await expect(promise).resolves.toBe(false);
  });

  it('does not close when clicking inside the modal', () => {
    render(h(ConfirmDialog));

    act(() => {
      confirm('Click inside');
    });

    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('has default OK and Cancel buttons', () => {
    render(h(ConfirmDialog));

    act(() => {
      confirm('Defaults?');
    });

    expect(screen.getByText('OK')).toBeInTheDocument();
    expect(screen.getByText('Cancel')).toBeInTheDocument();
  });

  it('closes on popstate (browser back)', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Go back?');
    });

    fireEvent(window, new PopStateEvent('popstate'));

    await expect(promise).resolves.toBe(false);
  });

  it('ignores keys other than Escape and Enter', async () => {
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Other key?');
    });

    fireEvent.keyDown(document, { key: 'a' });

    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await expect(promise).resolves.toBe(false);
  });

  it('goes back in history when the dialog closes', async () => {
    const backSpy = vi.spyOn(history, 'back').mockImplementation(() => {});
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('Back?');
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    await expect(promise).resolves.toBe(false);

    expect(backSpy).toHaveBeenCalled();
    backSpy.mockRestore();
  });

  it('does not call history.back when the dialog state was replaced meanwhile', async () => {
    const backSpy = vi.spyOn(history, 'back').mockImplementation(() => {});
    render(h(ConfirmDialog));

    let promise;
    act(() => {
      promise = confirm('State replaced?');
    });

    // another navigation replaced the state pushed by the dialog
    history.replaceState(null, '');
    fireEvent.keyDown(document, { key: 'Escape' });

    await expect(promise).resolves.toBe(false);
    expect(backSpy).not.toHaveBeenCalled();
    backSpy.mockRestore();
  });
});
