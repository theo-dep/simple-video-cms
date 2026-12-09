import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api.js';

function mockFetchOk(body = '', status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status,
    text: async () => body,
  });
}

function mockFetchError(status, body = '', statusText = '') {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: false,
    status,
    statusText,
    text: async () => body,
  });
}

beforeEach(() => {
  // jsdom defaults to online
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('api client — path helpers', () => {
  it('logsPath returns the logs endpoint', () => {
    expect(api.logsPath()).toBe('/api/logs');
  });

  it('videoPlaylistPath includes session when provided', () => {
    expect(api.videoPlaylistPath(42, 'abc123')).toBe('/api/video/42/playlist?session=abc123');
  });

  it('videoPlaylistPath omits session when null', () => {
    expect(api.videoPlaylistPath(42, null)).toBe('/api/video/42/playlist');
  });

  it('adminDownloadVideoPath returns the download endpoint', () => {
    expect(api.adminDownloadVideoPath(7)).toBe('/api/admin/download-video/7');
  });

  it('thumbnailPath returns the thumbnail endpoint', () => {
    expect(api.thumbnailPath(3)).toBe('/api/thumbnail/3');
  });
});

describe('api client — existing tests (kept)', () => {
  it('refresh returns parsed json payload', async () => {
    const fetchMock = mockFetchOk('{"id":1,"name":"alice"}');

    const result = await api.refresh();

    expect(fetchMock).toHaveBeenCalledWith('/api/refresh', {
      method: 'GET',
      credentials: 'same-origin',
    });
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ id: 1, name: 'alice' });
  });

  it('throws with status and message when request fails', async () => {
    mockFetchError(401, 'Invalid password', 'Unauthorized');

    await expect(api.login('alice', 'wrong')).rejects.toMatchObject({
      status: 401,
      message: 'Invalid password',
    });
  });

  it('returns null json when response body empty', async () => {
    mockFetchOk('', 204);

    const result = await api.logout();

    expect(result.status).toBe(204);
    expect(result.json).toBeNull();
  });

  it('uses status text when body reading fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Server down',
      text: async () => {
        throw new Error('read failure');
      },
    });

    await expect(api.refresh()).rejects.toMatchObject({
      status: 500,
      message: 'Server down',
    });
  });
});

describe('api client — auth methods', () => {
  it('login sends POST with URLSearchParams body', async () => {
    const fetchMock = mockFetchOk('{"id":1}');

    await api.login('alice', 'secret');

    expect(fetchMock).toHaveBeenCalledWith('/api/login', {
      method: 'POST',
      credentials: 'same-origin',
      body: expect.any(URLSearchParams),
    });
    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('username')).toBe('alice');
    expect(body.get('password')).toBe('secret');
  });

  it('logout sends POST without body', async () => {
    const fetchMock = mockFetchOk();

    await api.logout();

    expect(fetchMock).toHaveBeenCalledWith('/api/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  });

  it('addPassword sends all three fields', async () => {
    const fetchMock = mockFetchOk();

    await api.addPassword('bob', 'pass1', 'pass1');

    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('username')).toBe('bob');
    expect(body.get('password')).toBe('pass1');
    expect(body.get('confirmPassword')).toBe('pass1');
  });

  it('updateUsername sends username and password', async () => {
    const fetchMock = mockFetchOk();

    await api.updateUsername('newname', 'pw');

    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('username')).toBe('newname');
    expect(body.get('password')).toBe('pw');
  });

  it('updatePassword sends old, new and confirm', async () => {
    const fetchMock = mockFetchOk();

    await api.updatePassword('old', 'new', 'new');

    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('oldPassword')).toBe('old');
    expect(body.get('newPassword')).toBe('new');
    expect(body.get('confirmPassword')).toBe('new');
  });
});

describe('api client — logs', () => {
  it('logs sends POST with JSON body', async () => {
    const fetchMock = mockFetchOk();

    await api.logs({ level: 'info', msg: 'hello' });

    expect(fetchMock).toHaveBeenCalledWith('/api/logs', {
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({ level: 'info', msg: 'hello' }),
    });
  });
});

describe('api client — bookmark & video sessions', () => {
  it('bookmark sends POST with bookmarked param', async () => {
    const fetchMock = mockFetchOk();

    await api.bookmark(5, true);

    expect(fetchMock).toHaveBeenCalledWith('/api/bookmark/5', {
      method: 'POST',
      credentials: 'same-origin',
      body: expect.any(URLSearchParams),
    });
    expect(fetchMock.mock.calls[0][1].body.get('bookmarked')).toBe('true');
  });

  it('addVideoSession sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.addVideoSession(10);

    expect(fetchMock).toHaveBeenCalledWith('/api/add-video-session/10', {
      method: 'POST',
      credentials: 'same-origin',
    });
  });

  it('startVideoSession sends session param', async () => {
    const fetchMock = mockFetchOk();

    await api.startVideoSession(10, 'sess-abc');

    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('session')).toBe('sess-abc');
  });

  it('resetVideoSession sends session param', async () => {
    const fetchMock = mockFetchOk();

    await api.resetVideoSession(10, 'sess-abc');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/reset-video-session/10');
    expect(fetchMock.mock.calls[0][1].body.get('session')).toBe('sess-abc');
  });

  it('clearVideoSession sends session param', async () => {
    const fetchMock = mockFetchOk();

    await api.clearVideoSession(10, 'sess-abc');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/clear-video-session/10');
    expect(fetchMock.mock.calls[0][1].body.get('session')).toBe('sess-abc');
  });
});

describe('api client — admin stats', () => {
  it('adminStats sends GET', async () => {
    const fetchMock = mockFetchOk('{"videos":10}');

    const result = await api.adminStats();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/stats', {
      method: 'GET',
      credentials: 'same-origin',
    });
    expect(result.json).toEqual({ videos: 10 });
  });
});

describe('api client — admin video CRUD', () => {
  it('adminVideoList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminVideoList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/video-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminVideo sends GET with videoId', async () => {
    const fetchMock = mockFetchOk('{"id":3}');

    await api.adminVideo(3);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/video/3', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddVideo sends FormData with all fields', async () => {
    const fetchMock = mockFetchOk();
    const fakeFile = new Blob(['video'], { type: 'video/mp4' });

    await api.adminAddVideo(fakeFile, 'My Title', '2024-01-01', '1', '2,3', '4', '5', '6');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-video');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    const form = fetchMock.mock.calls[0][1].body;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('title')).toBe('My Title');
    expect(form.get('video')).toBeInstanceOf(Blob);
    expect(form.get('date')).toBe('2024-01-01');
    expect(form.get('locationId')).toBe('1');
    expect(form.get('authorIds')).toBe('2,3');
    expect(form.get('tagIds')).toBe('4');
    expect(form.get('groupIds')).toBe('5');
    expect(form.get('userIds')).toBe('6');
  });

  it('adminUpdateVideo sends URLSearchParams with all fields', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateVideo(7, 'New Title', '2024-06-15', '2', '1', '3', '4', '5');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-video/7');
    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('title')).toBe('New Title');
    expect(body.get('date')).toBe('2024-06-15');
    expect(body.get('locationId')).toBe('2');
    expect(body.get('authorIds')).toBe('1');
    expect(body.get('tagIds')).toBe('3');
    expect(body.get('groupIds')).toBe('4');
    expect(body.get('userIds')).toBe('5');
  });

  it('adminDeleteVideo sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeleteVideo(7);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delete-video/7', expect.objectContaining({ method: 'POST' }));
  });
});

describe('api client — admin location CRUD', () => {
  it('adminLocationList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminLocationList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/location-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddLocation sends name param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminAddLocation('Studio A');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-location');
    expect(fetchMock.mock.calls[0][1].body.get('name')).toBe('Studio A');
  });

  it('adminUpdateLocation sends name param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateLocation(3, 'Studio B');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-location/3');
    expect(fetchMock.mock.calls[0][1].body.get('name')).toBe('Studio B');
  });

  it('adminDeleteLocation sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeleteLocation(3);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delete-location/3', expect.objectContaining({ method: 'POST' }));
  });
});

describe('api client — admin author CRUD', () => {
  it('adminAuthorList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminAuthorList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/author-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddAuthor sends name param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminAddAuthor('Alice');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-author');
    expect(fetchMock.mock.calls[0][1].body.get('name')).toBe('Alice');
  });

  it('adminUpdateAuthor sends name param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateAuthor(5, 'Bob');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-author/5');
    expect(fetchMock.mock.calls[0][1].body.get('name')).toBe('Bob');
  });

  it('adminDeleteAuthor sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeleteAuthor(5);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delete-author/5', expect.objectContaining({ method: 'POST' }));
  });
});

describe('api client — admin tag CRUD', () => {
  it('adminTagList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminTagList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/tag-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddTag sends name param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminAddTag('summer');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-tag');
    expect(fetchMock.mock.calls[0][1].body.get('name')).toBe('summer');
  });

  it('adminUpdateTag sends name param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateTag(2, 'winter');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-tag/2');
    expect(fetchMock.mock.calls[0][1].body.get('name')).toBe('winter');
  });

  it('adminDeleteTag sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeleteTag(2);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delete-tag/2', expect.objectContaining({ method: 'POST' }));
  });
});

describe('api client — admin admin CRUD', () => {
  it('adminAdminList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminAdminList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/admin-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAdmin sends GET with adminId', async () => {
    const fetchMock = mockFetchOk('{"id":1}');

    await api.adminAdmin(1);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/admin/1', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddAdmin sends username param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminAddAdmin('root');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-admin');
    expect(fetchMock.mock.calls[0][1].body.get('username')).toBe('root');
  });

  it('adminUpdateAdmin sends username param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateAdmin(2, 'superadmin');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-admin/2');
    expect(fetchMock.mock.calls[0][1].body.get('username')).toBe('superadmin');
  });
});

describe('api client — admin user CRUD', () => {
  it('adminUserList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminUserList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/user-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminUser sends GET with userId', async () => {
    const fetchMock = mockFetchOk('{"id":4}');

    await api.adminUser(4);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/user/4', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddUser sends username, groupIds and videoIds', async () => {
    const fetchMock = mockFetchOk();

    await api.adminAddUser('charlie', '1,2', '3,4');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-user');
    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('username')).toBe('charlie');
    expect(body.get('groupIds')).toBe('1,2');
    expect(body.get('videoIds')).toBe('3,4');
  });

  it('adminUpdateUser sends all fields', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateUser(4, 'charlie2', '5', '6');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-user/4');
    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('username')).toBe('charlie2');
    expect(body.get('groupIds')).toBe('5');
    expect(body.get('videoIds')).toBe('6');
  });

  it('adminDeactivateUser sends deactivated param', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeactivateUser(4, true);

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/deactivate-user/4');
    expect(fetchMock.mock.calls[0][1].body.get('deactivated')).toBe('true');
  });

  it('adminResetUserPassword sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminResetUserPassword(4);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/reset-user-password/4', expect.objectContaining({ method: 'POST' }));
  });

  it('adminDeleteUser sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeleteUser(4);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delete-user/4', expect.objectContaining({ method: 'POST' }));
  });
});

describe('api client — admin group CRUD', () => {
  it('adminGroupList sends GET', async () => {
    const fetchMock = mockFetchOk('[]');

    await api.adminGroupList();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/group-list', expect.objectContaining({ method: 'GET' }));
  });

  it('adminGroup sends GET with groupId', async () => {
    const fetchMock = mockFetchOk('{"id":2}');

    await api.adminGroup(2);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/group/2', expect.objectContaining({ method: 'GET' }));
  });

  it('adminAddGroup sends name, userIds and videoIds', async () => {
    const fetchMock = mockFetchOk();

    await api.adminAddGroup('Team A', '1,2', '3');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/add-group');
    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('name')).toBe('Team A');
    expect(body.get('userIds')).toBe('1,2');
    expect(body.get('videoIds')).toBe('3');
  });

  it('adminUpdateGroup sends all fields', async () => {
    const fetchMock = mockFetchOk();

    await api.adminUpdateGroup(2, 'Team B', '4', '5');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/update-group/2');
    const body = fetchMock.mock.calls[0][1].body;
    expect(body.get('name')).toBe('Team B');
    expect(body.get('userIds')).toBe('4');
    expect(body.get('videoIds')).toBe('5');
  });

  it('adminDeleteGroup sends POST', async () => {
    const fetchMock = mockFetchOk();

    await api.adminDeleteGroup(2);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delete-group/2', expect.objectContaining({ method: 'POST' }));
  });
});

describe('api client — error handling', () => {
  it('throws Error with status when response not ok and body is empty', async () => {
    mockFetchError(404, '', 'Not Found');

    await expect(api.refresh()).rejects.toMatchObject({
      status: 404,
      message: 'HTTP 404',
    });
  });

  it('rethrows network TypeError and dispatches api-offline event', async () => {
    const offlineHandler = vi.fn();
    addEventListener('api-offline', offlineHandler);

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(api.refresh()).rejects.toThrow(TypeError);
    expect(offlineHandler).toHaveBeenCalledTimes(1);

    removeEventListener('api-offline', offlineHandler);
  });

  it('dispatches api-offline when navigator is offline', async () => {
    const offlineHandler = vi.fn();
    addEventListener('api-offline', offlineHandler);

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('some error'));

    await expect(api.refresh()).rejects.toThrow('some error');
    expect(offlineHandler).toHaveBeenCalledTimes(1);

    removeEventListener('api-offline', offlineHandler);
  });

  it('does not dispatch api-offline for non-network errors when online', async () => {
    const offlineHandler = vi.fn();
    addEventListener('api-offline', offlineHandler);

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected'));

    await expect(api.refresh()).rejects.toThrow('unexpected');
    expect(offlineHandler).not.toHaveBeenCalled();

    removeEventListener('api-offline', offlineHandler);
  });

  it('rethrows the original error on network failure', async () => {
    const networkError = new TypeError('Failed to fetch');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(networkError);

    await expect(api.refresh()).rejects.toBe(networkError);
  });
});
