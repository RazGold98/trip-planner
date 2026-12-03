// URLs only (eager '?url'): the SVG files themselves are emitted as separate assets.
// 'no-inline' keeps small SVGs from being inlined into this chunk as data URLs.
// '@flag-icons' is an alias to node_modules/flag-icons (see vite.config.ts).
const modules = import.meta.glob<string>('@flag-icons/flags/4x3/*.svg', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
});

export const FLAG_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(modules).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -4), url]),
);
