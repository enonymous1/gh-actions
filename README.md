# gh-actions

Central reusable GitHub Actions for `enonymous1` repos — one tool, one place, instead of recreating the same workflow in every Pages repo.

First tool: automated screenshots of a Pages site at desktop + mobile viewports, in light + dark themes.

## Description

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

## Project structure

```
.github/workflows/
  screenshot.yml   reusable workflow (job-level entry point)
  ci.yml           unit + integration tests, action + workflow end-to-end
screenshot/
  action.yml       composite action (step-level entry point)
  capture.mjs      Playwright capture: fresh context per viewport x theme
  parse.mjs        pure parsing/validation (unit-tested, no browser)
tests/
  parse.test.mjs   unit tests for parse.mjs
  capture.test.mjs integration: serves a fixture site, asserts real PNGs
  fixtures/site/   tiny system-aware page (light/dark, demo button)
docs/
  caller-example.yml   copy-paste caller workflow for a Pages repo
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

1. Push to `main` — CI must be green (tests + both end-to-end shoots of example.com).
2. Tag the release: `git tag v0.1.0 && git push origin v0.1.0`, then move the major tag: `git tag -f v1 && git push -f origin v1`.
3. Callers pin `@v1` and get the new version; callers pinning `@v0.1.0` stay frozen.

Follow-ups to a delivered commit always go in a new commit on top — never amend or rebase after the zip / push has been delivered.

## Known limitations

- v0.1.0 uploads an artifact only. It does not commit PNGs to a branch or post a PR comment with the desktop/mobile pair — those are the next modes (`commit`, `pr-comment`).
- Captures run sequentially (one context at a time). A 1-shot × 2-viewport × 2-theme run is 4 shots and takes well under a minute; parallelism is a later optimisation, not a v0.1 need.
- `isMobile` is set only for a viewport named `mobile`. A viewport named anything else gets a desktop context, whatever its width.
- `deviceScaleFactor` is 1 on every viewport, so a mobile PNG is 390px wide on disk. That is deliberate: the WhenWhere mobile shot came out much larger than the desktop one at scale factor 2.
- The reusable workflow references the composite action with the `$/screenshot` self-repository syntax (GitHub's recommended form — it resolves to this repo at the running commit). The first CI run after push is the verdict on that reference; if GitHub ever rejects it, the fallback is `enonymous1/gh-actions/screenshot@v1`.

## License

MIT — see `LICENSE`.
