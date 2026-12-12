import { describe, expect, it, vi } from 'vitest';

const consoleImported = vi.hoisted(() => ({ value: false }));

vi.mock('../component/App.js', async () => {
  const { h } = await import('preact');
  return {
    App: () => h('div', null, 'app stub'),
  };
});

vi.mock('../console.js', () => {
  consoleImported.value = true;
  return {};
});

await import('../index.js');

describe('index entry point', () => {
  it('renders the App into the document body', () => {
    expect(document.body.textContent).toContain('app stub');
  });

  it('installs the console forward', () => {
    expect(consoleImported.value).toBe(true);
  });
});
