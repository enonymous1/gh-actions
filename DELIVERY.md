# DELIVERY — gh-actions v0.3.0

## What it is

Central reusable GitHub Actions for `enonymous1` repos — one umbrella repo, callers pull only the workflow they reference.

- **v0.1.0 — screenshot:** reusable workflow `.github/workflows/screenshot.yml` + composite action `screenshot/action.yml` (Playwright 1.64.1, desktop 1280×800 + mobile 390×844, light + dark, artifact + `manifest.json`).
- **v0.2.0 — Pages deploy:** two reusable workflows so a new Pages repo can never ship the single-job bug again — `pages-deploy.yml` (build + deploy) + `pages-deploy-only.yml` (deploy only, no checkout, single `deploy-pages` step). Inputs: `runtime`, `install_command`/`build_command` (multi-line), `artifact_path`, `retention_days` 7, `deploy` bool.
- **v0.2.1 — caller permissions:** calling jobs grant `pages: write` + `id-token: write` (first CI run failed at parse time without them, run 46338584615).
- **v0.2.2 — capture path:** `github.action_path` already points at the action's own directory; the doubled `/screenshot/capture.mjs` became `/capture.mjs`.
- **v0.2.3 — retry a fresh deploy:** navigation retries a 404/timeout (4 attempts, 30s apart) so a Pages propagation race never commits an error page as the screenshots; a genuinely missing page still fails.
- **v0.2.4 — base URL path:** shot paths join onto the base URL's own path, so project Pages sites under `/<repo>/` shoot correctly.
- **v0.2.5 — scroll action:** `scroll` action type brings below-fold lazy content into view before the shot.
- **v0.3.0 — Pages site (this release):** a one-page static site for the repo.

## The site

`site/index.html` — one page, no build step, system-aware theme (light/dark via `prefers-color-scheme`, verified in both):

- What each of the three workflows does, with input lists.
- Copy-paste caller snippets with Copy buttons (screenshot, Pages deploy, Pages deploy only), including the required permissions block and the `output_dir: ${{ runner.temp }}/screenshots` tip for artifact-only runs.
- Demo gallery: four shots of a sample system-aware page — desktop/mobile × light/dark — captured by the workflow's own capture engine locally (external fetch is proxy-blocked on this box, so the subject is the local test fixture; probes confirmed `matchDark: false/true` and the correct body backgrounds).

Two real bugs found and fixed while verifying the page:

1. **`loading="lazy"` on the gallery images** — the images never loaded in a full-page screenshot (or in a viewport shot, where they're below the fold): a probe showed `complete: false`, `natural: 0x0`. Removed it; the gallery images now load eagerly.
2. **Grid stretch** — the grid's default `align-items: stretch` made the short desktop figures as tall as the 607px mobile figure, leaving a big white gap between image and caption. Added `align-items: start`; a probe confirmed desktop figures 215px, mobile 647px, all four images complete.

The site deploys through its own `pages-deploy.yml` (`.github/workflows/pages.yml`, runtime `static`, artifact `site/`, paths-filtered to `site/**` + the two workflow files) — the site is proof the workflow works. New guard tests assert the caller (static, `site`, permissions) and that all four demo images exist and are referenced.

## Gates run here (all green)

- `npm test`: **21/21** — 8 parse unit + 6 screenshot integration + 7 workflow guards (split, pins, retention, deploy job has no checkout, caller permissions, capture path, site caller + demo gallery).
- Site verified in headless Chrome: light + dark viewport shots, full-page shot, and a DOM probe (all four gallery images complete, correct natural sizes).
- YAML parses for all workflow/action/docs files; `node --check` clean.
- Every `uses:` verified against the action's own repo: checkout@v7, setup-node@v7, setup-python@v7, configure-pages@v6, upload-pages-artifact@v5, deploy-pages@v5, upload-artifact@v7.

## Still his

1. Push on top: `git push origin main` from the extracted copy (do not rebase/amend — `d174164` is live, and v0.2.2–v0.2.5 may already be pushed on top of it).
2. Tag the release: `git tag v0.3.0 && git push origin v0.3.0`, then `git tag -f v1 && git push -f origin v1` (skip v0.2.2–v0.2.5 tags — none had a green run; same reason v0.2.0/v0.2.1 were skipped).
3. Watch the next CI run, then the first real site deploy: the `pages.yml` workflow should publish the site at `https://enonymous1.github.io/gh-actions/`. Pages source must be GitHub Actions (already needed for CI's `test-pages` job).
4. Then wire one Pages repo with `docs/pages-caller-example.yml` — remembering the calling job needs the `pages: write` + `id-token: write` permissions block.

## Not yet done

- **Fresh-extraction verification NOT done** — the v0.1.0 zip tripped a security scan, awaiting his go-ahead (same pattern as react-workbench v0.2.0 / sheetcounter v0.2.0). The v0.3.0 zip below is CRC-clean, but it has not been extracted fresh and its gates have not been re-run from the extraction.
- No live Pages deploy through the new workflow yet — CI runs it with `deploy: false` only; the site deploy after this push is the first real one.
- Screenshot still artifact-only (no `commit` / `pr-comment` modes).
- Next candidates, ranked in `~/workspace/your_files/gh-actions-next-candidates-2026-11-29.md`: Python/Node CI, Android CI, release workflow, Dependabot template.
