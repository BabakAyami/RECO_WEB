# Project Guide

## Scope

- This is a dependency-free, Persian RTL browser application for local CSV structure validation and financial reconciliation dashboard viewing.
- Keep changes focused on the existing static HTML, CSS, and ES module architecture.

## Repository Layout

- `index.html` — single-page entry point, upload UI, reconciliation cards, and dashboard shell.
- `assets/styles.css` — global layout, responsive styles, RTL presentation, and component styling.
- `assets/app.js` — application wiring, rendering, file selection, validation queue, and dashboard actions.
- `assets/demo-config.js` — input-source schemas and reconciliation definitions.
- `assets/state.js` — immutable input state transitions and validation status values.
- `assets/schema-validator.js` — CSV header and structure checks.
- `assets/csv-worker.js` — worker-side CSV decoding and validation.
- `assets/validation-client.js` — browser worker client and validation queue.
- `assets/availability.js` — determines when reconciliation options are available.
- `assets/dashboard-view.js` — sandboxed dashboard iframe loading and navigation.
- `reference_files/` — sample CSV inputs used for manual or full-size checks.
- `tests/` — dependency-free phase tests and CSV fixtures.
- `vendor/` — checked-in third-party/static assets; avoid changing without need.

## Development Rules

- Preserve `lang="fa"`, `dir="rtl"`, accessible labels, keyboard navigation, and responsive behavior.
- Keep all file processing local to the browser. Do not add network requests, uploads, analytics, or external runtime dependencies.
- Use UTF-8 when editing Persian text and preserve existing Persian typography and terminology.
- Keep source IDs, schema headers, reconciliation IDs, and dashboard paths backward compatible unless the task explicitly changes them.
- Prefer small, localized edits. Do not modify generated/reference exports or large payload files unless requested.

## Verification

- Open `index.html` through a local web server or browser preview; workers and ES modules may not work from `file:` URLs in every browser.
- Check the upload flow for all three CSV sources, validation messages, reconciliation availability, and dashboard back navigation.
- Run the dependency-free tests by importing each test module in a module-capable browser runner and calling its exported `runTests()` function.
- Review `git diff` before handing off changes and confirm no unintended files changed.
