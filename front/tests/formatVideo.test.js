import { describe, expect, it } from 'vitest';

import { formatVideo } from '../utils/formatVideo.js';

describe('formatVideo', () => {
  it('formats a video with all fields', () => {
    const video = {
      title: 'My Trip',
      date: '2024-06-15',
      location: { name: 'Paris' },
      authors: [{ name: 'Alice' }, { name: 'Bob' }],
    };
    expect(formatVideo(video)).toBe('My Trip - 2024-06-15 - Paris - Alice, Bob');
  });

  it('formats a video with only a title', () => {
    const video = {
      title: 'Bare video',
      date: '',
      location: null,
      authors: [],
    };
    expect(formatVideo(video)).toBe('Bare video');
  });

  it('omits date when empty', () => {
    const video = {
      title: 'No date',
      date: '',
      location: { name: 'Lyon' },
      authors: [],
    };
    expect(formatVideo(video)).toBe('No date - Lyon');
  });

  it('omits location when null', () => {
    const video = {
      title: 'No location',
      date: '2024-01-01',
      location: null,
      authors: [{ name: 'Charlie' }],
    };
    expect(formatVideo(video)).toBe('No location - 2024-01-01 - Charlie');
  });

  it('omits authors when empty array', () => {
    const video = {
      title: 'No authors',
      date: '2024-01-01',
      location: { name: 'Nice' },
      authors: [],
    };
    expect(formatVideo(video)).toBe('No authors - 2024-01-01 - Nice');
  });

  it('handles a single author', () => {
    const video = {
      title: 'Solo',
      date: '',
      location: null,
      authors: [{ name: 'Dave' }],
    };
    expect(formatVideo(video)).toBe('Solo - Dave');
  });
});
