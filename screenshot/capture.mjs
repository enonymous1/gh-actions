// Capture desktop + mobile screenshots, light + dark, with Playwright.
// Usage:
//   node screenshot/capture.mjs --url https://example.com \
//     --shots '[{"name":"home","path":"/"}]' \
//     --viewports desktop:1280x800,mobile:390x844 --themes light,dark \
//     --wait-ms 2500 --output-dir screenshots
// Every input also reads from env (SCREENSHOT_URL, SCREENSHOT_SHOTS, ...)
// so the composite action can pass JSON safely without shell quoting.
//
// Lessons baked in from local shoots on this box:
// - One fresh browser context per viewport x theme. A reused profile that
//   previously saved a light theme in localStorage silently overrides dark
//   emulation, so contexts are never shared across themes.
// - Theme is set with Playwright colorScheme (CDP Emulation.setEmulatedMedia
//   equivalent). The --force-prefers-color-scheme CLI flag does NOT take
//   effect in headless Chrome here.
// - Chromium launches with --no-proxy-server: the MITM egress proxy made
//   localhost return HTTP 405 on local runs.
// - deviceScaleFactor is 1 on every viewport, so a mobile shot is 390px
//   wide on disk, not 780px — the "mobile screenshot comes out much larger
//   than desktop" complaint from the WhenWhere shoot.

import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import {
  DEFAULT_SHOTS,
  DEFAULT_THEMES,
  DEFAULT_VIEWPORTS,
  parseFullPage,
  parseRetryAttempts,
  parseRetryDelayMs,
  parseShots,
  parseThemes,
  parseViewports,
  parseWaitMs,
  resolveTargetUrl,
  shotFilename,
} from "./parse.mjs";

const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const DEFAULT_RETRY_ATTEMPTS = 4;
const DEFAULT_RETRY_DELAY_MS = 30000;

// A fresh deploy can take a minute or two to reach every Pages edge:
// the first load may answer 404 (or time out) while the deployment is
// still propagating. Retry the navigation before calling the shot a
// failure, so a propagation race never commits an error page as the
// screenshots. A genuinely missing page still fails, just after the
// retries run out (up to ~90s per shot at the defaults).
async function gotoWithRetry(page, target, timeoutMs, label, attempts, delayMs) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await page.goto(target, { waitUntil: "networkidle", timeout: timeoutMs });
      if (response && response.ok()) return response;
      lastError = new Error(`HTTP ${response ? response.status() : "no response"} for ${target}`);
    } catch (e) {
      lastError = e;
    }
    if (attempt < attempts) {
      console.log(`${label}: attempt ${attempt} failed (${lastError.message}) — retrying in ${delayMs / 1000}s`);
      await page.waitForTimeout(delayMs);
    }
  }
  throw new Error(`${label}: ${lastError.message} (after ${attempts} attempts)`);
}

function argValue(argv, name, envName, fallback) {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] !== undefined) return argv[i + 1];
  if (process.env[envName] !== undefined && process.env[envName] !== "") return process.env[envName];
  return fallback;
}

function probeExpression() {
  return "JSON.stringify({ matchDark: matchMedia('(prefers-color-scheme: dark)').matches, "
    + "bodyBg: getComputedStyle(document.body).backgroundColor })";
}

async function runActions(page, actions) {  for (const a of actions) {
    if (a.type === "click") {
      await page.click(a.selector, { timeout: 10000 });
    } else if (a.type === "scroll") {
      // Bring the element into view so lazy content below the fold
      // starts loading before the shot — pair with a wait action so
      // it has time to arrive. An element screenshot alone scrolls
      // too late: the shot fires before the images load.
      await page.locator(a.selector).scrollIntoViewIfNeeded({ timeout: 10000 });
    } else if (a.type === "wait") {
      await page.waitForTimeout(a.ms);
    } else if (a.type === "wait_for") {
      await page.waitForSelector(a.selector, { timeout: 10000 });
    }
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const url = argValue(argv, "--url", "SCREENSHOT_URL", "");
  if (!url) throw new Error("missing --url (or SCREENSHOT_URL)");
  const shots = parseShots(argValue(argv, "--shots", "SCREENSHOT_SHOTS", DEFAULT_SHOTS));
  const viewports = parseViewports(argValue(argv, "--viewports", "SCREENSHOT_VIEWPORTS", DEFAULT_VIEWPORTS));
  const themes = parseThemes(argValue(argv, "--themes", "SCREENSHOT_THEMES", DEFAULT_THEMES));
  const waitMs = parseWaitMs(argValue(argv, "--wait-ms", "SCREENSHOT_WAIT_MS", undefined), 2500);
  const fullPage = parseFullPage(argValue(argv, "--full-page", "SCREENSHOT_FULL_PAGE", undefined));
  const timeoutMs = parseWaitMs(argValue(argv, "--timeout-ms", "SCREENSHOT_TIMEOUT_MS", undefined), 30000);
  const retryAttempts = parseRetryAttempts(argValue(argv, "--retry-attempts", "SCREENSHOT_RETRY_ATTEMPTS", undefined), DEFAULT_RETRY_ATTEMPTS);
  const retryDelayMs = parseRetryDelayMs(argValue(argv, "--retry-delay-ms", "SCREENSHOT_RETRY_DELAY_MS", undefined), DEFAULT_RETRY_DELAY_MS);
  const outputDir = argValue(argv, "--output-dir", "SCREENSHOT_OUTPUT_DIR", "screenshots");
  mkdirSync(outputDir, { recursive: true });

  const browser = await chromium.launch({ args: ["--no-proxy-server"] });
  const manifest = { url, generatedAt: new Date().toISOString(), shots: [] };
  const failures = [];
  try {
    for (const shot of shots) {
      const target = resolveTargetUrl(url, shot);
      for (const viewport of viewports) {
        for (const theme of themes) {
          const file = shotFilename(shot.name, viewport.name, theme);
          const outPath = join(outputDir, file);
          try {
            const context = await browser.newContext({
              viewport: { width: viewport.width, height: viewport.height },
              colorScheme: theme,
              isMobile: viewport.isMobile,
              hasTouch: viewport.isMobile,
              deviceScaleFactor: 1,
              ...(viewport.isMobile ? { userAgent: MOBILE_UA } : {}),
            });
            const page = await context.newPage();
            await gotoWithRetry(page, target, timeoutMs, file, retryAttempts, retryDelayMs);
            await page.waitForTimeout(waitMs + (shot.wait_ms ?? 0));
            await runActions(page, shot.actions);
            const probe = await page.evaluate(probeExpression());
            if (shot.selector) {
              const el = await page.waitForSelector(shot.selector, { timeout: 10000 });
              await el.screenshot({ path: outPath });
            } else {
              await page.screenshot({ path: outPath, fullPage });
            }
            const { size } = statSync(outPath);
            console.log(`${file}: ${target} probe=${probe} bytes=${size}`);
            manifest.shots.push({
              name: shot.name, viewport: viewport.name, theme, file,
              url: target, width: viewport.width, height: viewport.height, bytes: size,
            });
            await context.close();
          } catch (e) {
            failures.push(`${file}: ${e.message}`);
            console.error(`${file}: FAILED ${e.message}`);
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`wrote ${manifest.shots.length} screenshot(s) to ${outputDir}/ (+ manifest.json)`);
  if (failures.length > 0) {
    console.error(`failures (${failures.length}):\n${failures.join("\n")}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
