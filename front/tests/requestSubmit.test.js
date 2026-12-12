import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestFormSubmit } from '../utils/requestSubmit.js';

describe('requestFormSubmit', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls form.requestSubmit when available', () => {
    const form = document.createElement('form');
    form.requestSubmit = vi.fn();

    requestFormSubmit(form);

    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
  });

  it('falls back to dispatching a submit event when requestSubmit is not a function', () => {
    const form = document.createElement('form');
    // Override requestSubmit to be a non-function (simulates old browsers)
    form.requestSubmit = undefined;

    const submitHandler = vi.fn((e) => e.preventDefault());
    form.addEventListener('submit', submitHandler);

    requestFormSubmit(form);

    expect(submitHandler).toHaveBeenCalledTimes(1);
  });
});
