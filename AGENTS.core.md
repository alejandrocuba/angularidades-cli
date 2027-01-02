# Core Agentic Engineering Protocols

> [!NOTE]
> Synced read-only from `alejandrocuba/repo-scaffolding-sync`. Project overrides: `AGENTS.md`. Design/a11y/markup: [DESIGN-SYSTEM.core.md](DESIGN-SYSTEM.core.md) + `DESIGN-SYSTEM.md`.

## 1. Determinism

- Pure fns, immutable data, framework-native reactivity; no mutable shared state.
- Never swallow errors silently; log w/ diagnostic context or bubble to explicit boundaries.
- Forms & WebMCP: use framework-native signal/reactive forms (avoid manual `[value]`/`(input)` DOM wiring) and declare WebMCP attributes (`toolname`, `tooldescription`, `toolparamdescription`) on user-facing `<form>` elements; omit `toolautosubmit` on mutating or CAPTCHA-protected forms.

## 2. Architecture

- SRP/DRY: 1 responsibility/module; extract repeated logic/styles into shared utilities.
- Async safety: guard against state updates/mutations on unmounted/destroyed components.

## 3. Documentation

- Comment/flag non-obvious, legacy, or surprising logic only.
- Single source of truth: never duplicate CSS token values (hex codes, font stacks, spacing, radii) in `DESIGN-SYSTEM.md`; reference the CSS token file (e.g., `src/styles/tokens.css`).
- No concrete versions in docs: never hardcode dependency/framework version numbers (or volatile counts/dates) in `README.md` or `AGENTS.md`; `package.json` and the lockfile are the source of truth.

## 4. Dependencies & Formatting

- `pnpm` only; human approval required for `package.json`/lockfile edits.
- CLI-only installs, scaffolds & upgrades: never hand-edit versions in `package.json` or guess commands/versions from memory. Query the package registry or official framework docs only when installing, scaffolding, or upgrading (especially majors), and use the package manager CLI plus the framework's official CLI/migration tool.
- Dependency hygiene: run `pnpm peers check` on upgrades and `pnpm audit --audit-level=high` in CI.
- Prettier per shared `.prettierrc` must pass pre-merge.

## 5. Security

- Sandboxed only; no `sudo` or out-of-workspace edits.
- XSS: prefer `textContent`; sanitize `innerHTML` via DOMPurify/Trusted Types.
- Supply chain: external CDN links require HTTPS, `integrity` (SRI), `crossorigin="anonymous"`.
- Source maps: exclude `sourcesContent` in prod (`hidden` or none).

## 6. Runtime & Memory

- SSR/SSG: guard `window`/`document` via lifecycle hooks or platform checks.
- Cleanup: clear timeouts, remove listeners, dispose subscriptions.
- INP: avoid long sync main-thread tasks; yield during heavy processing.
- Modern APIs: `fetch` only; ban `document.write`, sync XHR.
- PWA (Level 1 by default): Web App Manifest (`id`, `start_url`, `scope`, `display`, `192x192` + `512x512` `any` + `512x512` `maskable` icons, `apple-touch-icon`); no Service Worker on static sites (opt-in via `vite-plugin-pwa` for offline-capable Web Apps only; never `@angular/pwa` on AnalogJS).

## 7. CSS-First

- Native CSS (`@keyframes`, transitions, Scroll-Driven Animations) over JS for motion/reveals/hover/focus.
- Progressive enhancement: `@supports` fallbacks for modern CSS (e.g. `animation-timeline`).
- GPU compositor animations over CPU.

## 8. TypeScript

- Strict mode; ban `any` (`unknown` + type guards); prefer implicit inference.
- Justify/document `@ts-ignore` or lint disables.
- Object safety: prevent prototype pollution; use `structuredClone`, `Object.create(null)`.

## 9. Testing

- Mandate `.spec.ts` regression coverage; accurately simulate/assert user interactivity.

## 10. I/O Token Efficiency

- Concise instructions over prose; short deterministic IDs for inter-agent comms; strip superfluous payload metadata.

## 11. Git & Release

- Husky (`.husky/`): `package.json` requires `"prepare": "husky"`; `.husky/commit-msg` runs `pnpm exec commitlint --edit "$1"`; emit valid commits first try.
- Branches: `<type>/<kebab-case-description>` (e.g. `feat/dynamic-header`, `fix/grid-overlap`).
- Conventional Commits: `<type>(<scope>?): <imperative lowercase>` + optional body/footer (`BREAKING CHANGE:`). Types: `feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert`.
- Squash-Merge: PR titles must match Conventional Commits (`.github/workflows/pr-title-check.yml`).
- Release Please (SemVer): `feat:`→MINOR, `fix:`/`perf:`→PATCH, `feat!:`/`fix!:`/`BREAKING CHANGE:`→MAJOR; `chore|ci|docs|style|refactor|test`→no release.
- Skip CI on release PRs: `if: "${{ !startsWith(github.head_ref, 'release-please') }}"`.

## 12. Command Safety

- **HARD DENY**: recursive root/home deletes (`rm -rf /`, `~`, `$HOME`, `/*`); force-push (`-f`, `--force`, `+<branch>`) to `main`/`master`.
- **CONFIRM REQUIRED**: recursive deletes (`rm -r/-rf/-R/--recursive`); DB drops (`DROP TABLE/DATABASE`, `TRUNCATE`); git discards (`git reset --hard`, `checkout .`, `restore .`, `clean -fd`) & feature force-push (prefer `--force-with-lease`); infra teardown (`kubectl delete`, `docker rm -f`, `docker system prune`); obfuscation (`$IFS` split, `base64 -d | sh`, `curl ... | bash`).
- **SAFE EXCEPTIONS**: anchored autonomous `rm -rf` only for ephemeral dirs (`node_modules`, `.next`, `dist`, `build`, `__pycache__`, `.cache`, `.turbo`, `coverage`); no compound chains/substitutions.
- Fail closed on unverified args/paths/syntax.
- Additive guardrails: `AGENTS.md` may only tighten, never weaken core protections.
