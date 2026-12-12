import { fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';

import { VideoThumbnail } from '../component/VideoThumbnail.js';

describe('VideoThumbnail', () => {
  it('renders an img with the thumbnail URL', () => {
    render(h(VideoThumbnail, { id: 42, title: 'My Video' }));

    const img = screen.getByAltText('My Video');
    expect(img).toHaveAttribute('src', '/api/thumbnail/42');
  });

  it('uses lazy loading by default', () => {
    render(h(VideoThumbnail, { id: 1, title: 'Video' }));

    const img = screen.getByAltText('Video');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('fetchpriority', 'auto');
  });

  it('uses eager loading when priority is true', () => {
    render(h(VideoThumbnail, { id: 1, title: 'Video', priority: true }));

    const img = screen.getByAltText('Video');
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img).toHaveAttribute('fetchpriority', 'high');
  });

  it('hides img while loading', () => {
    render(h(VideoThumbnail, { id: 1, title: 'Video' }));

    const img = screen.getByAltText('Video');
    expect(img).toHaveStyle({ visibility: 'hidden' });
  });

  it('shows img after load event', () => {
    render(h(VideoThumbnail, { id: 1, title: 'Video' }));

    const img = screen.getByAltText('Video');
    fireEvent.load(img);

    expect(img).not.toHaveStyle({ visibility: 'hidden' });
  });

  it('shows placeholder on error', () => {
    const { container } = render(h(VideoThumbnail, { id: 1, title: 'Video' }));

    const img = screen.getByAltText('Video');
    fireEvent.error(img);

    // After error, only the placeholder SVG should remain (no img)
    expect(screen.queryByAltText('Video')).not.toBeInTheDocument();
    expect(container.querySelector('svg.thumbnail')).toBeInTheDocument();
  });

  it('sets width and height attributes', () => {
    render(h(VideoThumbnail, { id: 1, title: 'Video' }));

    const img = screen.getByAltText('Video');
    expect(img).toHaveAttribute('width', '320');
    expect(img).toHaveAttribute('height', '180');
  });

  it('sets decoding async', () => {
    render(h(VideoThumbnail, { id: 1, title: 'Video' }));

    const img = screen.getByAltText('Video');
    expect(img).toHaveAttribute('decoding', 'async');
  });
});
