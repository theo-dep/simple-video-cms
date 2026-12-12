import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { h } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeMock = vi.fn();
const adminAddVideoMock = vi.hoisted(() => vi.fn());
const invalidateVideosMock = vi.hoisted(() => vi.fn());
const storeMocks = vi.hoisted(() => ({
  loadGroups: vi.fn(),
  loadUsers: vi.fn(),
  loadLocations: vi.fn(),
  loadAuthors: vi.fn(),
  loadTags: vi.fn(),
  loadVideos: vi.fn(),
  onAddedLocation: vi.fn(),
  onEditLocation: vi.fn(),
  onDeletedLocation: vi.fn(),
  onAddedAuthor: vi.fn(),
  onEditAuthor: vi.fn(),
  onDeletedAuthor: vi.fn(),
  onAddedTag: vi.fn(),
  onEditTag: vi.fn(),
  onDeletedTag: vi.fn(),
}));

vi.mock('preact-iso', () => ({
  useLocation: () => ({ path: '/admin/new-video', query: {}, route: routeMock }),
}));

vi.mock('../hook/useTitle.js', () => ({
  useTitle: () => {},
}));

vi.mock('../api.js', () => ({
  api: {
    adminAddVideo: (...args) => adminAddVideoMock(...args),
  },
}));

vi.mock('../store/admin.js', () => ({
  groups: { value: null },
  users: { value: null },
  locations: { value: null },
  authors: { value: null },
  tags: { value: null },
  videos: { value: null },
  invalidateVideos: invalidateVideosMock,
  ...storeMocks,
}));

vi.mock('../store/auth.js', () => ({
  refreshRequested: { value: false },
}));

import AdminNewVideo from '../pages/AdminNewVideo.js';
import { groups, users, locations, authors, tags, videos } from '../store/admin.js';
import { refreshRequested } from '../store/auth.js';

function loadedLists() {
  locations.value = [{ id: 1, name: 'Gym' }];
  authors.value = [{ id: 1, name: 'Coach' }];
  tags.value = [{ id: 2, name: 'tech' }];
  groups.value = [{ id: 1, name: 'Team' }];
  users.value = [{ id: 2, name: 'bob' }];
  videos.value = [];
}

function fileInput(container) {
  return container.querySelector('input[name="file"]');
}

// fireEvent.change is unreliable here: the page renders preact/compat components
// (forwardRef dropdowns), which makes @testing-library/preact fire `input` instead
// of `change`. The page uses plain preact onChange (native change), so dispatch it.
function chooseFile(input, files) {
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  fireEvent(input, new Event('change', { bubbles: true }));
}

// jsdom cannot fill the internal FileList of a file input, so the `required` file
// input always fails constraint validation and requestSubmit never fires. Dispatch
// the submit event directly: the page submit logic is what is under test.
function submitForm(container) {
  fireEvent.submit(container.querySelector('form'));
}

// open a dropdown by its placeholder, then click the option row (the label is
// also present in the hidden native <select>, hence the closest() filter)
function selectOption(placeholder, label) {
  fireEvent.click(screen.getByText(placeholder));
  const option = screen.getAllByText(label).find((el) => el.closest('.select-dropdown-option'));
  fireEvent.click(option);
}

describe('AdminNewVideo page', () => {
  beforeEach(() => {
    routeMock.mockReset();
    adminAddVideoMock.mockReset();
    invalidateVideosMock.mockReset();
    Object.values(storeMocks).forEach((m) => m.mockReset());
    groups.value = null;
    users.value = null;
    locations.value = null;
    authors.value = null;
    tags.value = null;
    videos.value = null;
    refreshRequested.value = false;
  });

  it('loads all the lists and shows a loader while they are missing', () => {
    render(h(AdminNewVideo, {}));

    expect(storeMocks.loadLocations).toHaveBeenCalled();
    expect(storeMocks.loadAuthors).toHaveBeenCalled();
    expect(storeMocks.loadTags).toHaveBeenCalled();
    expect(storeMocks.loadGroups).toHaveBeenCalled();
    expect(storeMocks.loadUsers).toHaveBeenCalled();
    expect(storeMocks.loadVideos).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the upload form once the lists are loaded', () => {
    loadedLists();

    render(h(AdminNewVideo, {}));

    expect(screen.getByText('Upload video')).toBeInTheDocument();
    expect(screen.getByText('or drag a video here')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Video title')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Video date (optional)')).toBeInTheDocument();
    expect(screen.getByText('Video location (optional)')).toBeInTheDocument();
    expect(screen.getByText('Add authors to video (optional)')).toBeInTheDocument();
    expect(screen.getByText('Add tags to video (optional)')).toBeInTheDocument();
    expect(screen.getByText('Add groups to video (optional)')).toBeInTheDocument();
    expect(screen.getByText('Add users to video (optional)')).toBeInTheDocument();
  });

  it('does not render the group and user selects when they are empty', () => {
    loadedLists();
    groups.value = [];
    users.value = [];

    render(h(AdminNewVideo, {}));

    expect(screen.queryByText('Add groups to video (optional)')).not.toBeInTheDocument();
    expect(screen.queryByText('Add users to video (optional)')).not.toBeInTheDocument();
  });

  it('sets the file name and derives the title from the file name', () => {
    loadedLists();

    const { container } = render(h(AdminNewVideo, {}));

    chooseFile(fileInput(container), [new File(['data'], 'movie.mp4', { type: 'video/mp4' })]);

    expect(screen.getByText('movie.mp4')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Video title')).toHaveValue('movie');
  });

  it('keeps a title typed by the user when a file is chosen afterwards', () => {
    loadedLists();

    const { container } = render(h(AdminNewVideo, {}));

    fireEvent.input(screen.getByPlaceholderText('Video title'), { target: { value: 'My custom title' } });
    chooseFile(fileInput(container), [new File(['data'], 'movie.mp4', { type: 'video/mp4' })]);

    expect(screen.getByText('movie.mp4')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Video title')).toHaveValue('My custom title');
  });

  it('ignores a file change without file', () => {
    loadedLists();

    const { container } = render(h(AdminNewVideo, {}));

    chooseFile(fileInput(container), []);

    expect(screen.getByText('or drag a video here')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Video title')).toHaveValue('');
  });

  it('toggles the drop area highlight on drag events', () => {
    loadedLists();

    const { container } = render(h(AdminNewVideo, {}));
    const dropArea = container.querySelector('.file-drop-area');

    fireEvent.dragEnter(dropArea);
    expect(dropArea.classList.contains('is-active')).toBe(true);

    fireEvent.dragLeave(dropArea);
    expect(dropArea.classList.contains('is-active')).toBe(false);

    fireEvent.dragEnter(dropArea);
    fireEvent.drop(dropArea);
    expect(dropArea.classList.contains('is-active')).toBe(false);
  });

  it('shows similar videos matching the typed title', () => {
    loadedLists();
    videos.value = [{ id: 5, title: 'Existing clip', date: '2024-01-01', location: null, authors: [] }];

    render(h(AdminNewVideo, {}));

    expect(screen.queryByText('Similar videos')).not.toBeInTheDocument();

    fireEvent.input(screen.getByPlaceholderText('Video title'), { target: { value: 'Existing' } });

    const link = screen.getByRole('link', { name: 'Existing clip - 2024-01-01' });
    expect(link).toHaveAttribute('href', '/video/5');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('uploads the video and routes to the video list', async () => {
    loadedLists();
    adminAddVideoMock.mockResolvedValue({ status: 201 });

    const { container } = render(h(AdminNewVideo, {}));

    const file = new File(['data'], 'movie.mp4', { type: 'video/mp4' });
    chooseFile(fileInput(container), [file]);
    fireEvent.input(screen.getByPlaceholderText('Video date (optional)'), { target: { value: '2024-05-01' } });
    submitForm(container);

    await waitFor(() => {
      expect(adminAddVideoMock).toHaveBeenCalledWith(file, 'movie', '2024-05-01', null, [], [], [], []);
    });
    expect(invalidateVideosMock).toHaveBeenCalled();
    expect(refreshRequested.value).toBe(true);
    expect(routeMock).toHaveBeenCalledWith('/admin/video-list');
  });

  it('uploads the video with the selected location, authors, tags, groups and users', async () => {
    loadedLists();
    adminAddVideoMock.mockResolvedValue({ status: 201 });

    const { container } = render(h(AdminNewVideo, {}));

    const file = new File(['data'], 'movie.mp4', { type: 'video/mp4' });
    chooseFile(fileInput(container), [file]);
    fireEvent.input(screen.getByPlaceholderText('Video date (optional)'), { target: { value: '2024-05-01' } });
    selectOption('Video location (optional)', 'Gym');
    selectOption('Add authors to video (optional)', 'Coach');
    selectOption('Add tags to video (optional)', 'tech');
    selectOption('Add groups to video (optional)', 'Team');
    selectOption('Add users to video (optional)', 'bob');
    submitForm(container);

    await waitFor(() => {
      expect(adminAddVideoMock).toHaveBeenCalledWith(file, 'movie', '2024-05-01', '1', ['1'], ['2'], ['1'], ['2']);
    });
    expect(invalidateVideosMock).toHaveBeenCalled();
    expect(refreshRequested.value).toBe(true);
    expect(routeMock).toHaveBeenCalledWith('/admin/video-list');
  });

  it('rejects a title with special characters before calling the API', async () => {
    loadedLists();

    const { container } = render(h(AdminNewVideo, {}));

    chooseFile(fileInput(container), [new File(['data'], 'movie.mp4')]);
    fireEvent.input(screen.getByPlaceholderText('Video title'), { target: { value: 'bad#title' } });
    submitForm(container);

    await screen.findByText('Special characters not allowed except: . , ! ? \' " ( ) - _ : ;');
    expect(adminAddVideoMock).not.toHaveBeenCalled();
    expect(routeMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid date before calling the API', async () => {
    loadedLists();

    const { container } = render(h(AdminNewVideo, {}));

    chooseFile(fileInput(container), [new File(['data'], 'movie.mp4')]);
    fireEvent.input(screen.getByPlaceholderText('Video date (optional)'), { target: { value: 'yesterday' } });
    submitForm(container);

    await screen.findByText('Date format invalid: only numbers, / and - allowed');
    expect(adminAddVideoMock).not.toHaveBeenCalled();
    expect(routeMock).not.toHaveBeenCalled();
  });
});
