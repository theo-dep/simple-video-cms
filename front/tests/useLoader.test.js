import { act, renderHook } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useLoader } from '../hook/useLoader.js';

describe('useLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls apiCall on mount when data is not stored and returns isLoading true', () => {
    const apiCall = vi.fn();
    const { result } = renderHook(() => useLoader(apiCall, false));
    expect(apiCall).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(true);
  });

  it('does not call apiCall on mount when data is already stored and returns isLoading false', () => {
    const apiCall = vi.fn();
    const { result } = renderHook(() => useLoader(apiCall, true));
    expect(apiCall).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
  });

  it('calls apiCall again when retry-fetches event is dispatched', () => {
    const apiCall = vi.fn();
    renderHook(() => useLoader(apiCall, false));
    expect(apiCall).toHaveBeenCalledTimes(1);

    act(() => {
      dispatchEvent(new Event('retry-fetches'));
    });
    expect(apiCall).toHaveBeenCalledTimes(2);
  });

  it('does not call apiCall on retry-fetches when data is already stored', () => {
    const apiCall = vi.fn();
    renderHook(() => useLoader(apiCall, true));
    expect(apiCall).not.toHaveBeenCalled();

    act(() => {
      dispatchEvent(new Event('retry-fetches'));
    });
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('removes event listener on unmount', () => {
    const apiCall = vi.fn();
    const { unmount } = renderHook(() => useLoader(apiCall, false));
    expect(apiCall).toHaveBeenCalledTimes(1);

    act(() => {
      unmount();
    });

    act(() => {
      dispatchEvent(new Event('retry-fetches'));
    });
    expect(apiCall).toHaveBeenCalledTimes(1);
  });

  it('re-runs effect when deps change', () => {
    const apiCall = vi.fn();
    const { rerender } = renderHook(({ dep }) => useLoader(apiCall, false, [dep]), { initialProps: { dep: 1 } });
    expect(apiCall).toHaveBeenCalledTimes(1);

    rerender({ dep: 2 });
    expect(apiCall).toHaveBeenCalledTimes(2);
  });

  it('uses default empty deps array', () => {
    const apiCall = vi.fn();
    renderHook(() => useLoader(apiCall, false));
    expect(apiCall).toHaveBeenCalledTimes(1);
  });
});
