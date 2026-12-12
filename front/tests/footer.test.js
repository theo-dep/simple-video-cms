import { render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { Footer } from '../component/Footer.js';

describe('Footer', () => {
  it('renders the footer with tech links', () => {
    render(h(Footer));

    expect(screen.getByText('preact')).toHaveAttribute('href', 'https://preactjs.com/');
    expect(screen.getByText('cpp-httplib')).toHaveAttribute('href', 'https://yhirose.github.io/cpp-httplib/');
    expect(screen.getByText('Video.js')).toHaveAttribute('href', 'https://videojs.com/');
    expect(screen.getByText('FFmpeg')).toHaveAttribute('href', 'https://www.ffmpeg.org/');
    expect(screen.getByText('SQLite ORM')).toHaveAttribute('href', 'https://sqliteorm.com/');
  });

  it('renders GPL license link', () => {
    render(h(Footer));

    expect(screen.getByText('GPLv3')).toHaveAttribute('href', expect.stringContaining('LICENSE'));
  });

  it('renders open source project link', () => {
    render(h(Footer));

    expect(screen.getByText('Open Source Project')).toHaveAttribute('href', 'https://gitlab.devau.co/theo/simple-video-cms');
  });
});
