import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = join(root, "tests", "fixtures", "site");

function pngSize(buf) {
  // PNG IHDR: width at bytes 16-19, height at 20-23, big-endian.
  assert.equal(buf.subarray(1, 4).toString(), "PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function serveFixture() {
  const server = createServer((req, res) => {
    const stream = createReadStream(join(fixtureDir, "index.html"));
    stream.on("error", () => {
      res.writeHead(404);
      res.end();
    });
    res.writeHead(200, { "Content-Type": "text/html" });
    stream.pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

test("capture: desktop + mobile x light + dark, real PNG sizes", async () => {
  const server = await serveFixture();
  const out = await mkdtemp(join(tmpdir(), "gh-actions-shots-"));
  try {
    const port = server.address().port;
    await execFileAsync("node", [
      join(root, "screenshot", "capture.mjs"),
      "--url", `http://127.0.0.1:${port}`,
      "--shots", '[{"name":"home","path":"/"}]',
      "--viewports", "desktop:1280x800,mobile:390x844",
      "--themes", "light,dark",
      "--wait-ms", "200",
      "--output-dir", out,
    ], { timeout: 120000 });
    const files = (await readdir(out)).sort();
    assert.deepEqual(files, [
      "home-desktop-dark.png",
      "home-desktop-light.png",
      "home-mobile-dark.png",
      "home-mobile-light.png",
      "manifest.json",
    ]);
    const desktop = pngSize(await readFile(join(out, "home-desktop-light.png")));
    assert.deepEqual(desktop, { width: 1280, height: 800 });
    const mobile = pngSize(await readFile(join(out, "home-mobile-light.png")));
    assert.deepEqual(mobile, { width: 390, height: 844 });
    // Light and dark renders must actually differ (fresh context per theme).
    const light = await readFile(join(out, "home-desktop-light.png"));
    const dark = await readFile(join(out, "home-desktop-dark.png"));
    assert.notDeepEqual(light, dark);
    const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
    assert.equal(manifest.shots.length, 4);
    assert.equal(manifest.shots[0].url, `http://127.0.0.1:${port}/`);
  } finally {
    server.close();
  }
});

test("capture: click action + element selector", async () => {
  const server = await serveFixture();
  const out = await mkdtemp(join(tmpdir(), "gh-actions-shots-"));
  try {
    const port = server.address().port;
    await execFileAsync("node", [
      join(root, "screenshot", "capture.mjs"),
      "--url", `http://127.0.0.1:${port}`,
      "--shots",
      '[{"name":"demo","path":"/","selector":"#demo-content",'
        + '"actions":[{"type":"click","selector":"#demo-btn"}]}]',
      "--viewports", "desktop:1280x800",
      "--themes", "light",
      "--wait-ms", "200",
      "--output-dir", out,
    ], { timeout: 120000 });
    const info = await stat(join(out, "demo-desktop-light.png"));
    assert.ok(info.size > 1000, "element screenshot should be non-trivial");
    const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
    assert.equal(manifest.shots.length, 1);
  } finally {
    server.close();
  }
});
