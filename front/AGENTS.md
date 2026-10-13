# AGENTS.md — front

Preact web application (PWA) written in plain ES modules with `htm` tagged templates: **no JSX, no TypeScript**.
In development the server serves `front/` sources directly; Rollup only builds the production bundle into `dist/`.

Run every command from the repository root.

## Commands

| Goal                             | Command                                     |
| -------------------------------- | ------------------------------------------- |
| Tests + lint                     | `just check-front`                          |
| All tests                        | `just test-front`                           |
| Tests, filtered by file name     | `just test-front login`                     |
| ESLint                           | `just eslint`                               |
| Format changed files             | `npx prettier --write front/pages/Foo.js`   |
| Production bundle (into `dist/`) | `just build-front`                          |
| Dev server with the C++ back     | `just start-dev` then http://localhost:8080 |

## Layout

- `index.js`: entry point and routes (`preact-iso`). `index.html`, `manifest.json`, `sw.js` (Workbox service worker).
- `api.js`: every call to the back (`/api/...`) goes through the `api` object. Do not call `fetch` elsewhere.
- `pages/`: one component per route (`Admin*` pages are lazy-loaded through `utils/adminLazy.js`).
- `component/`: reusable components. `hook/`: custom hooks (`useLoader`, `useSearch`, `useTitle`).
- `store/`: global state with `@preact/signals` (`auth`, `cache`, `offline`, ...).
- `utils/`: pure helpers (formatting, validation).
- `assets/components/*.css`: one stylesheet per component, shared variables in `_variables.css`. No CSS framework.
  Icons come from `bootstrap-icons` through `component/Icon.js`.

## Read before changing

- `sw.js`, `store/cache.js`, `store/offline.js`, `store/wb.js`, downloads: `docs/offline.md`
- Video player, playlist requests, session renewal: `docs/video-streaming.md` and `docs/video-session.md`
- `store/auth.js`, login/reset pages, admin guards: `docs/auth.md` and `docs/permissions.md`

## Code style

- Components: named `export function Foo(...)` returning `` html`...` `` (`import { html } from 'htm/preact'`).
  Pages (and `component/Video.js`) use `export default`.
- Import paths are relative and include the `.js` extension.
- Prettier (`prettier.config.js`): 2 spaces, single quotes, semicolons, `printWidth` 150, trailing commas `es5`.
- ESLint: unused variables are errors; prefix intentionally unused parameters with `_`.

## Tests (Vitest + jsdom + Testing Library)

- Files: `front/tests/<name>.test.js`. Setup in `front/tests/setup.js` (jest-dom matchers, `window.__ENV__`).
- Mock `../api.js`, stores and `preact-iso` with `vi.mock(...)` **before** importing the tested module
  (see `front/tests/login.test.js`).
- Query the DOM by role/label/text (`screen.getByRole`, ...), not by CSS class.
- Any change of behaviour comes with a test. Write or update the test first, check it fails, then fix the code.

## Do not

- Add a dependency, a build step or a framework (JSX, TypeScript, CSS libraries) without asking.
- Edit `build/`, `dist/`, `coverage/`, `node_modules/` or `front/index-prod.html` (generated).
- Change the shape of a request in `api.js` without checking the matching route in `back/server.cpp`.
