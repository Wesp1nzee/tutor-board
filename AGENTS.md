# Guidelines

- For new DOM/browser API usage, use `app.ownerDocument` and `app.ownerWindow` instead of globals; without `app`, derive them from the mounted node's `ownerDocument` and its `defaultView`.
- When overriding properties of an existing type, prefer `Merge<Base, Overrides>` from `@excalidraw/common/utility-types` over `Omit<Base, keyof Overrides> & Overrides`.

## Tutor Board
- Local host UI and storage live in tutor/. Keep the Excalidraw editor and PR #12273 PDF pipeline shared. No telemetry or remote PDF/font services.
- Use Node 22.22+ and Yarn Classic 1.22.22. Install with yarn install --frozen-lockfile. See README-RU.md for Tutor-specific commands. Run typecheck, targeted Vitest, production build and browser smoke before release.
- Never commit runtimes, archives, real lesson data or installation directories. Keep server origin fixed at 127.0.0.1:3030 and preserve IndexedDB compatibility.
