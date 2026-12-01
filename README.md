# gh-actions

Central reusable GitHub Actions for `enonymous1` repos — one tool, one place, instead of recreating the same workflow in every Pages repo.

First tool: automated screenshots of a Pages site at desktop + mobile viewports, in light + dark themes.
Second tool (v0.2.0): split Pages build/deploy, so a new Pages repo can never ship the single-job bug again.

## Screenshot

`gh-actions` ships two entry points for the same capture engine (Playwright + Chromium, in `screenshot/`):

- **Reusable workflow** — `.github/workflows/screenshot.yml`. A whole job. A Pages repo calls it with ~15 lines and declares *what* to shoot; the *how* lives here.
- **Composite action** — `screenshot/action.yml`. A bundle of steps for use inside any job, e.g. when a repo already has a screenshot job and just wants the capture steps.

Both produce `<shot>-<viewport>-<theme>.png` files plus a `manifest.json`, and upload them as an artifact (30-day retention).

## Prerequisites

- A public repo (reusable workflows and composite actions referenced with `@v1` / `$/` need a public repo, or an internal repo with access enabled).
- The calling repo needs no screenshot tooling of its own — Node, Playwright and Chromium are installed inside the action run.

## Installation (calling repo)

No install. Add one workflow file — see `docs/caller-example.yml` for a copy-paste version.

```yaml
# .github/workflows/screenshots.yml in the Pages repo
name: Screenshots
on:
  workflow_run:
    workflows: ["Deploy to GitHub Pages"]
    types: [completed]
  workflow_dispatch:
jobs:
  shoot:
    if: ${{ github.event.workflow_run.conclusion == 'success' || github.event_name == 'workflow_dispatch' }}
    uses: enonymous1/gh-actions/.github/workflows/screenshot.yml@v1
    with:
      url: https://enonymous1.github.io/<repo>/
```

Trigger on `workflow_run` after the Pages deploy succeeds — never shoot in the same job as the deploy. (Standing rule: a single job that uploads the Pages artifact and deploys it in the same job hits the "Found 0 artifact(s)" transient; the same split applies here — shoot the *live* URL after deploy.)

## Usage

### Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `url` | — (required) | Base URL to shoot |
| `shots` | `[{"name":"home","path":"/"}]` | JSON array of shots: `{name, path?, url?, selector?, wait_ms?, actions?}` |
| `viewports` | `desktop:1280x800,mobile:390x844` | Comma list `name:WIDTHxHEIGHT` |
| `themes` | `light,dark` | Comma list, `light` and/or `dark` |
| `wait_ms` | `2500` | Settle wait after network idle, per shot |
| `full_page` | `false` | Capture the full scrollable page |
| `output_dir` | `screenshots` | Where PNGs + `manifest.json` go |
| `artifact_name` | `screenshots` | Uploaded artifact name |

### Shots

```json
[
  { "name": "home", "path": "/" },
  {
    "name": "demo",
    "path": "/",
    "selector": "#demo-panel",
    "actions": [
      { "type": "click", "selector": "#demo-btn" },
      { "type": "wait_for", "selector": "#demo-panel.open" }
    ]
  }
]
```

- `path` is relative to `url`; `url` overrides it for a fully different page.
- `selector` captures just that element instead of the page.
- `actions` run after the settle wait: `click` a selector, `wait` N ms, `wait_for` a selector. This covers the demo-mode / sample-data cases (a plain `goto + screenshot` gives an empty canvas on those pages).

### Output files

```
screenshots/
  home-desktop-light.png
  home-desktop-dark.png
  home-mobile-light.png
  home-mobile-dark.png
  manifest.json
```

`manifest.json` lists every shot with its URL, viewport, theme, dimensions and byte size — the jpl-dev cards / README thumbnails can read it instead of guessing filenames.

### Using the composite action directly

```yaml
jobs:
  shoot:
    runs-on: ubuntu-latest
    steps:
      - uses: enonymous1/gh-actions/screenshot@v1
        with:
          url: https://enonymous1.github.io/<repo>/
```

## Pages deploy

Two reusable workflows, both split build/deploy with the pinned versions (checkout@v7, setup-node@v7, setup-python@v7, configure-pages@v6, upload-pages-artifact@v5, deploy-pages@v5). The split is the fix: a single job that uploads the Pages artifact and deploys it in the same job hits the "Found 0 artifact(s)" transient, and a failed deploy job can then just be re-run on its own. Artifact retention defaults to 7 days — the 1-day default is an expiry trap for a deploy re-run.

- **`pages-deploy.yml`** — build + deploy in one call. Inputs: `runtime` (`static` | `node` | `python` | `node-python`, default `static`), `node_version` (24), `python_version` (3.12), `install_command` (e.g. `npm ci`, multi-line allowed), `build_command` (e.g. `npm run build` or `python scripts/freeze.py`, multi-line allowed), `artifact_path` (e.g. `dist`, `site`, `freeze-site`, `_site`, `.`), `retention_days` (7), `deploy` (true; false = build + upload only, for CI checks and PR builds).
- **`pages-deploy-only.yml`** — deploy only, for repos whose build job does checks a one-line `build_command` can't express. The caller builds and uploads the artifact, then calls this as its deploy job. One job, no checkout, single `deploy-pages` step.

**Permissions rule (callers must do this):** a reusable workflow's jobs can only use the permissions the *calling* job grants. The nested deploy job requests `pages: write` + `id-token: write`, so every calling job must grant them:
```yaml
permissions:
  contents: read
  pages: write
  id-token: write
```
GitHub validates that at parse time, even with `deploy: false` — the first CI run failed on exactly this (run 46338584615: nested job requesting `pages: write, id-token: write`, only allowed `pages: none, id-token: none`).

No tests in either workflow — tests live in each repo's `ci.yml`, as they do in all 44 live Pages workflows (only 3 have a test job in the Pages workflow itself). Copy-paste callers for both shapes are in `docs/pages-caller-example.yml`.

There is deliberately no composite action for Pages: a composite action runs inside one job, and the split across two jobs is the fix.

## Pages site

`site/` is a one-page static site for the repo — what each workflow does, copy-paste callers, and a demo gallery of screenshots shot by the workflow itself. It deploys through its own `pages-deploy.yml` (`.github/workflows/pages.yml`, runtime `static`, artifact `site/`), so the site is proof the workflow works. Live at `https://enonymous1.github.io/gh-actions/` once Pages is set to GitHub Actions.

## Sheets sync

Keeps a site's `content.json` fallback fresh from the Google Sheet non-technical editors use. The site reads the published Sheet CSV live at runtime and falls back to `content.json` beside the page — this workflow is the build-time half that keeps the fallback from going stale.

- **Reusable workflow `sheets-sync.yml`** (plus composite action `sheets-sync/action.yml` for use inside your own job). Inputs: `sheet_csv_url` (required, the published CSV URL), `output_path` (`content.json`), `commit_message`, `node_version` (24).
- **Contract:** CSV header `key,text,image,alt`; JSON shape `{ "key": { "text", "image", "alt" } }` with empty fields omitted, key order = row order, 2-space indent. The CSV parser is the site's own, ported verbatim — the same input means the same thing in the browser and in the sync. A duplicate key fails the run rather than silently letting "last one wins" decide.
- **Commit only on change**, and **never trigger on push**: the caller workflow runs on `schedule` and/or `workflow_dispatch` only, or the sync would re-run on its own commit. The commit does trigger the caller's Pages deploy — that's how the fresh content goes live.
- **Permissions:** the sync job commits and pushes, so it requests `contents: write` — the calling job must grant it (same rule as pages-deploy). Copy-paste caller in `docs/sheets-sync-caller-example.yml`.

## Project structure

```
.github/workflows/
  screenshot.yml   reusable workflow (job-level entry point)
  pages-deploy.yml       reusable workflow: Pages build + deploy
  pages-deploy-only.yml  reusable workflow: Pages deploy only
  ci.yml           unit + integration tests, action + workflow end-to-end
screenshot/
  action.yml       composite action (step-level entry point)
  capture.mjs      Playwright capture: fresh context per viewport x theme
  parse.mjs        pure parsing/validation (unit-tested, no browser)
tests/
  parse.test.mjs   unit tests for parse.mjs
  capture.test.mjs integration: serves a fixture site, asserts real PNGs
  workflows.test.mjs guards for the Pages workflows (split, pins, retention)
  fixtures/site/   tiny system-aware page (light/dark, demo button)
docs/
  caller-example.yml   copy-paste screenshot caller for a Pages repo
  pages-caller-example.yml   copy-paste Pages callers (build+deploy, deploy-only)
```

## Local development

```sh
npm ci
npx playwright install chromium
npm test
```

`npm test` runs the unit tests plus two integration tests that serve the fixture site on localhost and shoot it for real. It asserts PNG dimensions from the IHDR header (desktop 1280×800, mobile 390×844) and that light and dark renders differ.

Shoot a live site by hand:

```sh
node screenshot/capture.mjs --url https://enonymous1.github.io/vcard-workbench/ \
  --shots '[{"name":"home","path":"/"}]' --output-dir /tmp/shots
```

## Deployment (releasing a new version)

1. Push to `main` — CI must be green (tests + both end-to-end shoots of example.com + the Pages build-only run).
2. Tag the release: `git tag v0.4.0 && git push origin v0.4.0`, then move the major tag: `git tag -f v1 && git push -f origin v1`.
3. Callers pin `@v1` and get the new version; callers pinning `@v0.4.0` stay frozen.

Follow-ups to a delivered commit always go in a new commit on top — never amend or rebase after the zip / push has been delivered.

## Known limitations

- v0.2.0 adds Pages deploy (build+deploy and deploy-only reusable workflows). Proven on real sites since: the coming-soon caller deploys whenwhere.biz and the drone-light-shows caller deploys its Pages site, both through the reusable workflow.
- v0.2.3: the screenshot capture retries a failed load (up to 4 tries, 30s apart) and fails the shot on a non-200 response, so a fresh deploy that 404s briefly while it propagates can never be committed as the screenshots. A caller that wants to re-shoot a set the gate calls current dispatches its workflow with the `force` input.
- v0.2.4: a shot path now joins onto the base URL's own path. `new URL("/x", base)` resolves against the origin root and drops a project Pages site's `/<repo>/` prefix — every project-site shot was aimed at the bare user-site root (which 404s). The coming-soon caller was never affected: its base is the domain root. The v0.2.3 retry is what turned this from a silent wrong commit into a loud failure.
- v0.2.5: a `scroll` action (`{type: "scroll", selector}`) — brings an element into view before the shot, so lazy content below the fold starts loading. Pair it with a `wait`. An element screenshot alone scrolls too late: the shot fires before the images load (the drone site's six `loading="lazy"` occasion photos proved it — the bottom row came out empty without the scroll).
- v0.1.0 screenshot uploads an artifact only. It does not commit PNGs to a branch or post a PR comment with the desktop/mobile pair — those are the next modes (`commit`, `pr-comment`).
- Captures run sequentially (one context at a time). A 1-shot × 2-viewport × 2-theme run is 4 shots and takes well under a minute; parallelism is a later optimisation, not a v0.1 need.
- `isMobile` is set only for a viewport named `mobile`. A viewport named anything else gets a desktop context, whatever its width.
- `deviceScaleFactor` is 1 on every viewport, so a mobile PNG is 390px wide on disk. That is deliberate: the WhenWhere mobile shot came out much larger than the desktop one at scale factor 2.
- The reusable workflow references the composite action with the `$/screenshot` self-repository syntax (GitHub's recommended form — it resolves to this repo at the running commit). The first CI run after push is the verdict on that reference; if GitHub ever rejects it, the fallback is `enonymous1/gh-actions/screenshot@v1`.

## License

MIT — see `LICENSE`.
