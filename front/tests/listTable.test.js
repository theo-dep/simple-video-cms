import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const stableQuery = {};

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/list', query: stableQuery, route: routeMock }),
}));

import { ListTable } from '../component/ListTable.js';

const columns = [
  { key: 'name', label: 'Name' },
  { key: 'date', label: 'Date' },
];

const items = [
  { id: 1, name: 'Beta', date: '2024-02-01' },
  { id: 2, name: 'Alpha', date: '2024-01-01' },
  { id: 3, name: 'Gamma', date: '2024-03-01' },
];

function renderExpanded(item) {
  return h('div', { class: 'expanded' }, `Details for ${item.name}`);
}

describe('ListTable', () => {
  it('renders title, search, and items', () => {
    render(h(ListTable, { title: 'My List', columns, items, searchKeys: ['name'], addContent: 'Add', addLink: '/add', renderExpanded }));

    expect(screen.getByRole('heading', { name: 'My List' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Gamma')).toBeInTheDocument();
  });

  it('renders add link', () => {
    render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], addContent: 'Add new', addLink: '/new', renderExpanded }));

    expect(screen.getByText('Add new')).toHaveAttribute('href', '/new');
  });

  it('sorts by first column on mount (asc)', () => {
    const { container } = render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], renderExpanded }));

    const rows = container.querySelectorAll('.list-row');
    // dir: 1 means ascending: Alpha, Beta, Gamma
    expect(rows[0]).toHaveTextContent('Alpha');
    expect(rows[1]).toHaveTextContent('Beta');
    expect(rows[2]).toHaveTextContent('Gamma');
  });

  it('toggles sort direction when clicking a column header', () => {
    const { container } = render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], renderExpanded }));

    // Click the Name header to toggle sort (dir flips from 1 to -1 = descending)
    fireEvent.click(screen.getByText('Name'));

    const rows = container.querySelectorAll('.list-row');
    // Now descending: Gamma, Beta, Alpha
    expect(rows[0]).toHaveTextContent('Gamma');
    expect(rows[1]).toHaveTextContent('Beta');
    expect(rows[2]).toHaveTextContent('Alpha');
  });

  it('expands and collapses a row when clicked', () => {
    render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], renderExpanded }));

    // Initially no expanded content
    expect(screen.queryByText('Details for Beta')).not.toBeInTheDocument();

    // Click on a row to expand
    fireEvent.click(screen.getByText('Beta'));
    expect(screen.getByText('Details for Beta')).toBeInTheDocument();

    // Click again to collapse
    fireEvent.click(screen.getByText('Beta'));
    expect(screen.queryByText('Details for Beta')).not.toBeInTheDocument();
  });

  it('expands all and collapses all', () => {
    render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], renderExpanded }));

    // Click "Expand all"
    fireEvent.click(screen.getByText('Expand all'));
    expect(screen.getByText('Details for Beta')).toBeInTheDocument();
    expect(screen.getByText('Details for Alpha')).toBeInTheDocument();
    expect(screen.getByText('Details for Gamma')).toBeInTheDocument();

    // Now the button should say "Collapse all"
    fireEvent.click(screen.getByText('Collapse all'));
    expect(screen.queryByText('Details for Beta')).not.toBeInTheDocument();
  });

  it('filters items via search input', async () => {
    render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], renderExpanded }));

    fireEvent.input(screen.getByPlaceholderText('Search'), { target: { value: 'gamma' } });

    // Search is async (state update + Fuse.js) — use findBy
    await screen.findByText('Gamma');
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
  });

  it('uses custom idKey', () => {
    const customItems = [
      { uuid: 'a', name: 'First' },
      { uuid: 'b', name: 'Second' },
    ];
    const { container } = render(
      h(ListTable, {
        title: 'List',
        columns: [{ key: 'name', label: 'Name' }],
        items: customItems,
        searchKeys: ['name'],
        idKey: 'uuid',
        renderExpanded,
      })
    );

    const rows = container.querySelectorAll('.list-row');
    expect(rows).toHaveLength(2);
  });

  it('renders column with custom render function', () => {
    const cols = [{ key: 'name', label: 'Name', render: (item) => h('strong', {}, item.name.toUpperCase()) }];

    render(h(ListTable, { title: 'List', columns: cols, items: [{ id: 1, name: 'alpha' }], searchKeys: ['name'], renderExpanded }));

    expect(screen.getByText('ALPHA')).toBeInTheDocument();
  });

  it('hides non-primary columns from header', () => {
    const cols = [
      { key: 'name', label: 'Name' },
      { key: 'secret', label: 'Secret', primary: false },
    ];

    render(h(ListTable, { title: 'List', columns: cols, items: [{ id: 1, name: 'Test', secret: 'hidden' }], searchKeys: ['name'], renderExpanded }));

    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(screen.queryByText('Secret')).not.toBeInTheDocument();
  });

  it('disables row click when renderExpanded returns null', () => {
    const { container } = render(h(ListTable, { title: 'List', columns, items, searchKeys: ['name'], renderExpanded: () => null }));

    const summary = container.querySelector('.list-row-summary');
    expect(summary).toHaveClass('is-disabled');
  });

  it('handles null/undefined items in sort', () => {
    const sparseItems = [
      { id: 1, name: 'Beta', date: null },
      { id: 2, name: 'Alpha', date: '2024-01-01' },
    ];

    const { container } = render(h(ListTable, { title: 'List', columns, items: sparseItems, searchKeys: ['name'], renderExpanded }));

    // Should not crash — null values sort last
    const rows = container.querySelectorAll('.list-row');
    expect(rows).toHaveLength(2);
  });

  it('sorts missing values last when sorting by a column with null values', () => {
    const sparseItems = [
      { id: 1, name: 'Beta', date: null },
      { id: 2, name: 'Alpha', date: '2024-01-01' },
      { id: 3, name: 'Gamma', date: '2024-03-01' },
    ];

    const { container } = render(h(ListTable, { title: 'List', columns, items: sparseItems, searchKeys: ['name'], renderExpanded }));

    fireEvent.click(screen.getByText('Date'));

    const rows = container.querySelectorAll('.list-row');
    // descending by date, the null value sorts last
    expect(rows[0]).toHaveTextContent('Gamma');
    expect(rows[1]).toHaveTextContent('Alpha');
    expect(rows[2]).toHaveTextContent('Beta');
  });

  it('uses sortValue when provided', () => {
    const cols = [{ key: 'name', label: 'Name', sortValue: (item) => item.name.toLowerCase() }];
    const mixedItems = [
      { id: 1, name: 'banana' },
      { id: 2, name: 'Apple' },
    ];

    const { container } = render(h(ListTable, { title: 'List', columns: cols, items: mixedItems, searchKeys: ['name'], renderExpanded }));

    const rows = container.querySelectorAll('.list-row');
    // Asc sort by lowercase: apple, banana
    expect(rows[0]).toHaveTextContent('Apple');
    expect(rows[1]).toHaveTextContent('banana');
  });
});
