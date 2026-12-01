import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function load(name) {
  return readFile(join(root, ".github", "workflows", name), "utf8");
}

// Workflow headers carry caller examples in comments (including
// actions/checkout@v7) — strip comment lines before asserting on the
// workflow's own steps, or the examples would trip the guards.
function code(yml) {
  return yml
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
}

// Guards for the Pages workflows: the split is the fix, so assert it
// structurally — the deploy job must never gain a checkout step, the
// versions must stay on the pinned majors, and the artifact must outlive
// a deploy re-run a week later.

test("pages-deploy: split jobs, pinned versions, retention", async () => {
  const yml = code(await load("pages-deploy.yml"));
  assert.match(yml, /actions\/checkout@v7/);
  assert.match(yml, /actions\/setup-node@v7/);
  assert.match(yml, /actions\/setup-python@v7/);
  assert.match(yml, /actions\/configure-pages@v6/);
  assert.match(yml, /actions\/upload-pages-artifact@v5/);
  assert.match(yml, /actions\/deploy-pages@v5/);
  assert.match(yml, /retention-days: \${{ inputs\.retention_days }}/);
  assert.match(yml, /default: 7/);
  assert.match(yml, /group: pages/);
  assert.match(yml, /cancel-in-progress: false/);
  // Deploy job is the last job and contains no checkout step. Match the
  // job header exactly ("\n  deploy:\n") — the inputs block also has a
  // `deploy:` key, at deeper indentation.
  const deployAt = yml.indexOf("\n  deploy:\n");
  assert.ok(deployAt > 0, "deploy job exists");
  assert.ok(!yml.slice(deployAt).includes("actions/checkout"), "deploy job must not check out");
  assert.ok(yml.slice(deployAt).includes("pages: write"), "deploy job needs pages: write");
  assert.ok(yml.slice(deployAt).includes("id-token: write"), "deploy job needs id-token: write");
  assert.ok(yml.slice(deployAt).includes("needs: build"), "deploy job needs build");
  // No stale majors anywhere in the file.
  assert.ok(!yml.includes("checkout@v4") && !yml.includes("checkout@v5") && !yml.includes("checkout@v6"));
  assert.ok(!yml.includes("upload-pages-artifact@v3"));
  assert.ok(!yml.includes("deploy-pages@v4"));
});

test("pages-deploy-only: one job, deploy step only, no checkout", async () => {
  const yml = code(await load("pages-deploy-only.yml"));
  assert.match(yml, /actions\/deploy-pages@v5/);
  assert.ok(!yml.includes("actions/checkout"), "deploy-only must not check out");
  assert.ok(!yml.includes("upload-pages-artifact"), "deploy-only must not upload");
  assert.ok(yml.includes("pages: write") && yml.includes("id-token: write"));
  assert.match(yml, /group: pages/);
});

test("screenshot workflow still references the composite action by $/", async () => {
  const yml = code(await load("screenshot.yml"));
  assert.match(yml, /uses: \$\/screenshot/);
});

test("ci: caller jobs grant what the called workflows request", async () => {
  const ci = code(await load("ci.yml"));
  // The test-pages job calls pages-deploy.yml, whose nested deploy job
  // requests pages:write + id-token:write. The calling job must grant
  // them or GitHub rejects the run at parse time (run 46338584615).
  const at = ci.indexOf("  test-pages:");
  assert.ok(at > 0, "test-pages job exists");
  const job = ci.slice(at);
  assert.ok(job.includes("pages: write"), "test-pages must grant pages: write");
  assert.ok(job.includes("id-token: write"), "test-pages must grant id-token: write");
});

test("composite action: capture path is relative to github.action_path", async () => {
  const action = await readFile(join(root, "screenshot", "action.yml"), "utf8");
  // github.action_path already points at the action's own directory
  // (.../screenshot), so a /screenshot/ segment doubles it and the run
  // fails MODULE_NOT_FOUND (first $/ run after the v0.2.1 push).
  assert.match(action, /github\.action_path \}\}\/capture\.mjs/);
  assert.ok(
    !action.includes("action_path }}/screenshot/capture.mjs"),
    "must not repeat the screenshot/ directory under github.action_path",
  );
});

test("site: pages.yml deploys the site through pages-deploy", async () => {
  const yml = code(await load("pages.yml"));
  assert.match(yml, /uses: \.\/\.github\/workflows\/pages-deploy\.yml/);
  assert.match(yml, /runtime: static/);
  assert.match(yml, /artifact_path: site/);
  // Same permissions rule as every other pages-deploy caller.
  assert.ok(yml.includes("pages: write"), "pages.yml must grant pages: write");
  assert.ok(yml.includes("id-token: write"), "pages.yml must grant id-token: write");
});

test("site: demo gallery images exist and are referenced", async () => {
  const html = await readFile(join(root, "site", "index.html"), "utf8");
  const files = [
    "home-desktop-light.png",
    "home-desktop-dark.png",
    "home-mobile-light.png",
    "home-mobile-dark.png",
  ];
  for (const file of files) {
    assert.ok(html.includes(`demo/${file}`), `index.html references demo/${file}`);
    await stat(join(root, "site", "demo", file));
  }
  const manifest = JSON.parse(await readFile(join(root, "site", "demo", "manifest.json"), "utf8"));
  assert.equal(manifest.shots.length, 4, "demo manifest has all four shots");
});

test("sheets-sync: workflow_call only, $/ action, commit-if-changed, contents: write", async () => {
  const yml = code(await load("sheets-sync.yml"));
  // workflow_call only — a push trigger would make the sync re-run on
  // its own commit. The caller workflow carries schedule/dispatch.
  assert.match(yml, /on:\n  workflow_call:/);
  assert.ok(!yml.includes("push:"), "sheets-sync must never trigger on push");
  assert.ok(!yml.includes("schedule:"), "schedule lives in the caller, not here");
  assert.match(yml, /uses: \$\/sheets-sync/);
  assert.match(yml, /uses: actions\/checkout@v7/);
  assert.match(yml, /git diff --quiet/);
  assert.match(yml, /git push/);
  const syncAt = yml.indexOf("\n  sync:\n");
  assert.ok(syncAt > 0, "sync job exists");
  assert.ok(yml.slice(syncAt).includes("contents: write"), "sync job needs contents: write");
  assert.match(yml, /group: sheets-sync/);
  assert.match(yml, /cancel-in-progress: false/);
});

test("sheets-sync: composite action runs sync.mjs from github.action_path", async () => {
  const action = await readFile(join(root, "sheets-sync", "action.yml"), "utf8");
  assert.match(action, /github\.action_path \}\}\/sync\.mjs/);
  assert.ok(!action.includes("action_path }}/sheets-sync/sync.mjs"), "must not repeat the directory");
});
