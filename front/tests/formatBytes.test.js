import { describe, expect, it } from 'vitest';

import { formatBytes } from '../utils/formatBytes.js';

describe('formatBytes', () => {
  it('returns "0 bytes" for zero', () => {
    expect(formatBytes(0)).toBe('0 bytes');
  });

  it('returns "0 bytes" for falsy values', () => {
    expect(formatBytes(null)).toBe('0 bytes');
    expect(formatBytes(undefined)).toBe('0 bytes');
    expect(formatBytes('')).toBe('0 bytes');
    expect(formatBytes(NaN)).toBe('0 bytes');
  });

  it('formats bytes below 1 KB', () => {
    expect(formatBytes(1)).toBe('1 bytes');
    expect(formatBytes(512)).toBe('512 bytes');
    expect(formatBytes(1023)).toBe('1023 bytes');
  });

  it('formats kilobytes', () => {
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 100)).toBe('100 KB');
  });

  it('formats megabytes', () => {
    expect(formatBytes(1024 * 1024)).toBe('1 MB');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
  });

  it('formats gigabytes', () => {
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1 GB');
    expect(formatBytes(1024 * 1024 * 1024 * 3)).toBe('3 GB');
  });

  it('formats terabytes', () => {
    expect(formatBytes(1024 ** 4)).toBe('1 TB');
    expect(formatBytes(1024 ** 4 * 2.5)).toBe('2.5 TB');
  });

  it('formats petabytes', () => {
    expect(formatBytes(1024 ** 5)).toBe('1 PB');
  });

  it('rounds to two decimal places', () => {
    expect(formatBytes(1234)).toBe('1.21 KB');
    expect(formatBytes(1234567)).toBe('1.18 MB');
  });
});
