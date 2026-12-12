import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const locationState = vi.hoisted(() => ({
  path: '/videos',
  query: {},
}));

vi.mock('preact-iso', () => ({
  useLocation: () => ({
    path: locationState.path,
    query: locationState.query,
    route: routeMock,
  }),
}));

import { SearchInput } from '../component/SearchInput.js';

beforeEach(() => {
  routeMock.mockReset();
  locationState.path = '/videos';
  locationState.query = {};
});

describe('SearchInput', () => {
  it('renders a search input', () => {
    render(h(SearchInput, { onSearch: vi.fn() }));
    expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
  });

  it('calls onSearch with input value', () => {
    const onSearch = vi.fn();
    render(h(SearchInput, { onSearch }));

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'hello' } });

    expect(onSearch).toHaveBeenCalledWith('hello');
  });

  it('updates the URL with search param on input', () => {
    render(h(SearchInput, { onSearch: vi.fn() }));

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'test' } });

    expect(routeMock).toHaveBeenCalledWith('/videos?search=test', true);
  });

  it('removes search param from URL when input is cleared', () => {
    render(h(SearchInput, { onSearch: vi.fn() }));

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'test' } });
    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: '' } });

    expect(routeMock).toHaveBeenLastCalledWith('/videos', true);
  });

  it('preserves other query params when searching', () => {
    locationState.query = { page: '2' };
    render(h(SearchInput, { onSearch: vi.fn() }));

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'abc' } });

    expect(routeMock).toHaveBeenCalledWith('/videos?page=2&search=abc', true);
  });

  it('shows clear button when there is text', () => {
    render(h(SearchInput, { onSearch: vi.fn() }));

    // No clear button initially
    expect(screen.queryByLabelText('Clear search')).not.toBeInTheDocument();

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'text' } });

    expect(screen.getByLabelText('Clear search')).toBeInTheDocument();
  });

  it('clears the input when clicking the clear button', () => {
    const onSearch = vi.fn();
    render(h(SearchInput, { onSearch }));

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'text' } });
    fireEvent.click(screen.getByLabelText('Clear search'));

    expect(screen.getByPlaceholderText('Search')).toHaveValue('');
    expect(onSearch).toHaveBeenLastCalledWith('');
    expect(routeMock).toHaveBeenLastCalledWith('/videos', true);
  });

  it('initializes from location query on mount', () => {
    locationState.query = { search: 'initial' };
    const onSearch = vi.fn();
    render(h(SearchInput, { onSearch }));

    expect(screen.getByPlaceholderText('Search')).toHaveValue('initial');
    expect(onSearch).toHaveBeenCalledWith('initial');
  });

  it('updates when location query changes', () => {
    const onSearch = vi.fn();
    const { rerender } = render(h(SearchInput, { onSearch }));

    locationState.query = { search: 'updated' };
    rerender(h(SearchInput, { onSearch }));

    expect(screen.getByPlaceholderText('Search')).toHaveValue('updated');
  });
});
