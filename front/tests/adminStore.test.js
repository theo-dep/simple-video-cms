import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  adminStats: vi.fn(),
  adminAdminList: vi.fn(),
  adminGroupList: vi.fn(),
  adminUserList: vi.fn(),
  adminVideoList: vi.fn(),
  adminLocationList: vi.fn(),
  adminAuthorList: vi.fn(),
  adminTagList: vi.fn(),
  adminAdmin: vi.fn(),
  adminGroup: vi.fn(),
  adminUser: vi.fn(),
  adminVideo: vi.fn(),
  adminAddLocation: vi.fn(),
  adminUpdateLocation: vi.fn(),
  adminDeleteLocation: vi.fn(),
  adminAddAuthor: vi.fn(),
  adminUpdateAuthor: vi.fn(),
  adminDeleteAuthor: vi.fn(),
  adminAddTag: vi.fn(),
  adminUpdateTag: vi.fn(),
  adminDeleteTag: vi.fn(),
}));

vi.mock('../api.js', () => ({
  api: apiMocks,
}));

import {
  stats,
  admins,
  groups,
  users,
  videos,
  locations,
  authors,
  tags,
  selectedAdmin,
  selectedGroup,
  selectedUser,
  selectedVideo,
  loadStats,
  loadAdmins,
  loadGroups,
  loadUsers,
  loadVideos,
  loadLocations,
  loadAuthors,
  loadTags,
  loadAdmin,
  loadGroup,
  loadUser,
  loadVideo,
  invalidateAdmins,
  invalidateGroups,
  invalidateUsers,
  invalidateVideos,
  invalidateAdminLists,
  onAddedLocation,
  onEditLocation,
  onDeletedLocation,
  onAddedAuthor,
  onEditAuthor,
  onDeletedAuthor,
  onAddedTag,
  onEditTag,
  onDeletedTag,
} from '../store/admin.js';

function resetAllSignals() {
  stats.value = null;
  admins.value = null;
  groups.value = null;
  users.value = null;
  videos.value = null;
  locations.value = null;
  authors.value = null;
  tags.value = null;
  selectedAdmin.value = null;
  selectedGroup.value = null;
  selectedUser.value = null;
  selectedVideo.value = null;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetAllSignals();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('admin store — load functions', () => {
  it('loadStats populates stats signal', async () => {
    apiMocks.adminStats.mockResolvedValue({ json: { videos: 5, users: 3 } });

    await loadStats();

    expect(stats.value).toEqual({ videos: 5, users: 3 });
  });

  it('loadAdmins populates admins signal', async () => {
    apiMocks.adminAdminList.mockResolvedValue({ json: [{ id: 1, name: 'root' }] });

    await loadAdmins();

    expect(admins.value).toEqual([{ id: 1, name: 'root' }]);
  });

  it('loadGroups populates groups signal', async () => {
    apiMocks.adminGroupList.mockResolvedValue({ json: [{ id: 1, name: 'Team' }] });

    await loadGroups();

    expect(groups.value).toEqual([{ id: 1, name: 'Team' }]);
  });

  it('loadUsers populates users signal', async () => {
    apiMocks.adminUserList.mockResolvedValue({ json: [{ id: 1, name: 'alice' }] });

    await loadUsers();

    expect(users.value).toEqual([{ id: 1, name: 'alice' }]);
  });

  it('loadVideos populates videos signal', async () => {
    apiMocks.adminVideoList.mockResolvedValue({ json: [{ id: 1, title: 'Demo' }] });

    await loadVideos();

    expect(videos.value).toEqual([{ id: 1, title: 'Demo' }]);
  });

  it('loadLocations populates locations signal', async () => {
    apiMocks.adminLocationList.mockResolvedValue({ json: [{ id: 1, name: 'Studio' }] });

    await loadLocations();

    expect(locations.value).toEqual([{ id: 1, name: 'Studio' }]);
  });

  it('loadAuthors populates authors signal', async () => {
    apiMocks.adminAuthorList.mockResolvedValue({ json: [{ id: 1, name: 'Alice' }] });

    await loadAuthors();

    expect(authors.value).toEqual([{ id: 1, name: 'Alice' }]);
  });

  it('loadTags populates tags signal', async () => {
    apiMocks.adminTagList.mockResolvedValue({ json: [{ id: 1, name: 'summer' }] });

    await loadTags();

    expect(tags.value).toEqual([{ id: 1, name: 'summer' }]);
  });

  it('loadAdmin populates selectedAdmin signal', async () => {
    apiMocks.adminAdmin.mockResolvedValue({ json: { id: 2, name: 'admin2' } });

    await loadAdmin(2);

    expect(apiMocks.adminAdmin).toHaveBeenCalledWith(2);
    expect(selectedAdmin.value).toEqual({ id: 2, name: 'admin2' });
  });

  it('loadGroup populates selectedGroup signal', async () => {
    apiMocks.adminGroup.mockResolvedValue({ json: { id: 3, name: 'Group3' } });

    await loadGroup(3);

    expect(selectedGroup.value).toEqual({ id: 3, name: 'Group3' });
  });

  it('loadUser populates selectedUser signal', async () => {
    apiMocks.adminUser.mockResolvedValue({ json: { id: 4, name: 'user4' } });

    await loadUser(4);

    expect(selectedUser.value).toEqual({ id: 4, name: 'user4' });
  });

  it('loadVideo populates selectedVideo signal', async () => {
    apiMocks.adminVideo.mockResolvedValue({ json: { id: 5, title: 'Video5' } });

    await loadVideo(5);

    expect(selectedVideo.value).toEqual({ id: 5, title: 'Video5' });
  });

  it('uses raw response when json is null', async () => {
    apiMocks.adminStats.mockResolvedValue({ json: null, raw: 'data' });

    await loadStats();

    expect(stats.value).toEqual({ json: null, raw: 'data' });
  });

  it('logs error and leaves signal null when API call fails', async () => {
    apiMocks.adminStats.mockRejectedValue(new Error('network down'));

    await loadStats();

    expect(console.error).toHaveBeenCalledWith(expect.any(Error));
    expect(stats.value).toBeNull();
  });

  it('does not leak an unhandled rejection when an API call fails', async () => {
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    globalThis.process.on('unhandledRejection', onUnhandled);
    apiMocks.adminStats.mockRejectedValue(new Error('network down'));

    await loadStats();
    // let the event loop emit unhandledRejection if a floating promise was left behind
    await new Promise((resolve) => setTimeout(resolve, 10));

    globalThis.process.off('unhandledRejection', onUnhandled);
    expect(unhandled).toEqual([]);
  });

  it('deduplicates concurrent identical requests', async () => {
    let resolvePromise;
    apiMocks.adminStats.mockReturnValue(
      new Promise((resolve) => {
        resolvePromise = resolve;
      })
    );

    const p1 = loadStats();
    const p2 = loadStats();

    expect(apiMocks.adminStats).toHaveBeenCalledTimes(1);

    resolvePromise({ json: { videos: 1 } });
    await Promise.all([p1, p2]);

    expect(stats.value).toEqual({ videos: 1 });
  });

  it('superseded request does not overwrite newer result', async () => {
    // loadAdmin(1) and loadAdmin(2) have different keys (no dedup) but the same target (selectedAdmin)
    let resolveFirst;
    apiMocks.adminAdmin
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
      )
      .mockResolvedValueOnce({ json: { id: 2, name: 'newer' } });

    const p1 = loadAdmin(1);
    const p2 = loadAdmin(2);

    // Resolve the second (newer) request first
    await p2;
    expect(selectedAdmin.value).toEqual({ id: 2, name: 'newer' });

    // Now resolve the first (superseded) request — should not overwrite
    resolveFirst({ json: { id: 1, name: 'older' } });
    await p1;
    expect(selectedAdmin.value).toEqual({ id: 2, name: 'newer' });
  });
});

describe('admin store — invalidate functions', () => {
  it('invalidateAdmins resets admins and stats', () => {
    admins.value = [{ id: 1 }];
    stats.value = { videos: 5 };

    invalidateAdmins();

    expect(admins.value).toBeNull();
    expect(stats.value).toBeNull();
  });

  it('invalidateGroups resets groups and stats', () => {
    groups.value = [{ id: 1 }];
    stats.value = { videos: 5 };

    invalidateGroups();

    expect(groups.value).toBeNull();
    expect(stats.value).toBeNull();
  });

  it('invalidateUsers resets users and stats', () => {
    users.value = [{ id: 1 }];
    stats.value = { videos: 5 };

    invalidateUsers();

    expect(users.value).toBeNull();
    expect(stats.value).toBeNull();
  });

  it('invalidateVideos resets videos and stats', () => {
    videos.value = [{ id: 1 }];
    stats.value = { videos: 5 };

    invalidateVideos();

    expect(videos.value).toBeNull();
    expect(stats.value).toBeNull();
  });

  it('invalidateAdminLists resets users, groups and videos', () => {
    users.value = [{ id: 1 }];
    groups.value = [{ id: 1 }];
    videos.value = [{ id: 1 }];

    invalidateAdminLists();

    expect(users.value).toBeNull();
    expect(groups.value).toBeNull();
    expect(videos.value).toBeNull();
  });
});

describe('admin store — location CRUD', () => {
  it('onAddedLocation adds a location sorted by name and returns id', async () => {
    locations.value = [{ id: 1, name: 'Beta' }];
    apiMocks.adminAddLocation.mockResolvedValue({ json: { id: 2 } });

    const id = await onAddedLocation('Alpha');

    expect(id).toBe(2);
    expect(locations.value).toEqual([
      { id: 2, name: 'Alpha' },
      { id: 1, name: 'Beta' },
    ]);
  });

  it('onAddedLocation trims the value', async () => {
    locations.value = [];
    apiMocks.adminAddLocation.mockResolvedValue({ json: { id: 1 } });

    await onAddedLocation('  Studio  ');

    expect(apiMocks.adminAddLocation).toHaveBeenCalledWith('Studio');
    expect(locations.value).toEqual([{ id: 1, name: 'Studio' }]);
  });

  it('onAddedLocation returns null when API returns no json', async () => {
    locations.value = [];
    apiMocks.adminAddLocation.mockResolvedValue({ json: null });

    const id = await onAddedLocation('Studio');

    expect(id).toBeNull();
  });

  it('onAddedLocation throws on invalid characters', async () => {
    locations.value = [];

    await expect(onAddedLocation('Studio<script>')).rejects.toThrow('Special characters not allowed');
    expect(apiMocks.adminAddLocation).not.toHaveBeenCalled();
  });

  it('onEditLocation updates the location name and re-sorts (numeric id)', async () => {
    locations.value = [
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
    ];
    apiMocks.adminUpdateLocation.mockResolvedValue({ json: null });

    await onEditLocation(2, 'Aaa');

    expect(apiMocks.adminUpdateLocation).toHaveBeenCalledWith(2, 'Aaa');
    expect(locations.value).toEqual([
      { id: 2, name: 'Aaa' },
      { id: 1, name: 'Alpha' },
    ]);
  });

  it('onEditLocation updates with string id', async () => {
    locations.value = [{ id: 1, name: 'Alpha' }];
    apiMocks.adminUpdateLocation.mockResolvedValue({ json: null });

    await onEditLocation('1', 'NewName');

    expect(locations.value).toEqual([{ id: 1, name: 'NewName' }]);
  });

  it('onEditLocation does nothing when name is unchanged', async () => {
    locations.value = [{ id: 1, name: 'Alpha' }];

    await onEditLocation(1, 'Alpha');

    expect(apiMocks.adminUpdateLocation).not.toHaveBeenCalled();
  });

  it('onEditLocation does nothing when id not found in list', async () => {
    locations.value = [{ id: 1, name: 'Alpha' }];

    await onEditLocation(99, 'New');

    expect(apiMocks.adminUpdateLocation).not.toHaveBeenCalled();
    expect(locations.value).toEqual([{ id: 1, name: 'Alpha' }]);
  });

  it('onEditLocation does nothing when list is null', async () => {
    locations.value = null;

    await onEditLocation(1, 'New');

    expect(apiMocks.adminUpdateLocation).not.toHaveBeenCalled();
  });

  it('onDeletedLocation removes the location from the list', async () => {
    locations.value = [
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
    ];
    apiMocks.adminDeleteLocation.mockResolvedValue({ json: null });

    await onDeletedLocation(1);

    expect(apiMocks.adminDeleteLocation).toHaveBeenCalledWith(1);
    expect(locations.value).toEqual([{ id: 2, name: 'Beta' }]);
  });

  it('onDeletedLocation matches id as string', async () => {
    locations.value = [{ id: 1, name: 'Alpha' }];
    apiMocks.adminDeleteLocation.mockResolvedValue({ json: null });

    await onDeletedLocation('1');

    expect(locations.value).toEqual([]);
  });
});

describe('admin store — author CRUD', () => {
  it('onAddedAuthor adds and sorts', async () => {
    authors.value = [{ id: 1, name: 'Bob' }];
    apiMocks.adminAddAuthor.mockResolvedValue({ json: { id: 2 } });

    const id = await onAddedAuthor('Alice');

    expect(id).toBe(2);
    expect(authors.value).toEqual([
      { id: 2, name: 'Alice' },
      { id: 1, name: 'Bob' },
    ]);
  });

  it('onEditAuthor updates and re-sorts (numeric id)', async () => {
    authors.value = [
      { id: 1, name: 'Bob' },
      { id: 2, name: 'Charlie' },
    ];
    apiMocks.adminUpdateAuthor.mockResolvedValue({ json: null });

    await onEditAuthor(2, 'Aaron');

    expect(authors.value).toEqual([
      { id: 2, name: 'Aaron' },
      { id: 1, name: 'Bob' },
    ]);
  });

  it('onDeletedAuthor removes from list', async () => {
    authors.value = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    apiMocks.adminDeleteAuthor.mockResolvedValue({ json: null });

    await onDeletedAuthor(1);

    expect(authors.value).toEqual([{ id: 2, name: 'Bob' }]);
  });
});

describe('admin store — tag CRUD', () => {
  it('onAddedTag adds and sorts', async () => {
    tags.value = [{ id: 1, name: 'winter' }];
    apiMocks.adminAddTag.mockResolvedValue({ json: { id: 2 } });

    const id = await onAddedTag('summer');

    expect(id).toBe(2);
    // 'summer' < 'winter' alphabetically
    expect(tags.value).toEqual([
      { id: 2, name: 'summer' },
      { id: 1, name: 'winter' },
    ]);
  });

  it('onEditTag updates name (numeric id)', async () => {
    tags.value = [{ id: 1, name: 'old' }];
    apiMocks.adminUpdateTag.mockResolvedValue({ json: null });

    await onEditTag(1, 'new');

    expect(tags.value).toEqual([{ id: 1, name: 'new' }]);
  });

  it('onDeletedTag removes from list', async () => {
    tags.value = [
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ];
    apiMocks.adminDeleteTag.mockResolvedValue({ json: null });

    await onDeletedTag(2);

    expect(tags.value).toEqual([{ id: 1, name: 'a' }]);
  });
});
