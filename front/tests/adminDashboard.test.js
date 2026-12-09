import { render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadStatsMock = vi.hoisted(() => vi.fn());

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../store/admin.js', () => ({
  stats: { value: null },
  loadStats: loadStatsMock,
}));

import AdminDashboard from '../pages/AdminDashboard.js';
import { stats } from '../store/admin.js';

describe('AdminDashboard page', () => {
  beforeEach(() => {
    loadStatsMock.mockReset();
    stats.value = null;
  });

  it('loads the stats and shows a loader while they are missing', () => {
    render(h(AdminDashboard, {}));

    expect(loadStatsMock).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the statistics once loaded', () => {
    stats.value = { userCount: 5, groupCount: 2, videoCount: 9 };

    render(h(AdminDashboard, {}));

    expect(loadStatsMock).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Simple Video CMS Statistics' })).toBeInTheDocument();
    expect(screen.getByText('Total number of users registered')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '5' })).toHaveAttribute('href', '/admin/user-list');
    expect(screen.getByText('Total number of groups registered')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2' })).toHaveAttribute('href', '/admin/group-list');
    expect(screen.getByText('Total number of videos uploaded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '9' })).toHaveAttribute('href', '/admin/video-list');
  });
});
