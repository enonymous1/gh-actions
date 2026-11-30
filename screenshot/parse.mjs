// Pure parsing / validation for the screenshot capture.
// No browser dependency, so unit tests import this directly.
// Keep every regex backslash-free ([0-9] instead of \d): backslashes get
// doubled in transit through heredocs and file writes on this box.

export const THEMES = ["light", "dark"];
export const DEFAULT_VIEWPORTS = "desktop:1280x800,mobile:390x844";
export const DEFAULT_THEMES = "light,dark";
export const DEFAULT_SHOTS = '[{"name":"home","path":"/"}]';

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const SIZE_RE = /^([0-9]+)x([0-9]+)$/;

function fail(message) {
  throw new Error(message);
}

export function parseViewports(input) {
  const raw = String(input ?? "").trim();
  if (!raw) fail("viewports must not be empty, e.g. 'desktop:1280x800,mobile:390x844'");
  const out = [];
  for (const part of raw.split(",")) {
    const item = part.trim();
    if (!item) fail(`bad viewport entry in '${raw}'`);
    let name;
    let size;
    const colon = item.indexOf(":");
    if (colon >= 0) {
      name = item.slice(0, colon).trim();
      size = item.slice(colon + 1).trim();
    } else {
      size = item;
      name = item;
    }
    if (!NAME_RE.test(name)) fail(`bad viewport name '${name}' (lowercase letters, digits, hyphens)`);
    const m = SIZE_RE.exec(size);
    if (!m) fail(`bad viewport size '${size}' (expected WIDTHxHEIGHT, e.g. 1280x800)`);
    const width = Number(m[1]);
    const height = Number(m[2]);
    if (width < 320 || width > 3840) fail(`viewport width ${width} out of range 320-3840`);
    if (height < 320 || height > 2160) fail(`viewport height ${height} out of range 320-2160`);
    if (out.some((v) => v.name === name)) fail(`duplicate viewport name '${name}'`);
    out.push({ name, width, height, isMobile: name === "mobile" });
  }
  return out;
}

export function parseThemes(input) {
  const raw = String(input ?? "").trim();
  if (!raw) fail("themes must not be empty, e.g. 'light,dark'");
  const out = [];
  for (const part of raw.split(",")) {
    const theme = part.trim();
    if (!THEMES.includes(theme)) fail(`bad theme '${theme}' (allowed: ${THEMES.join(", ")})`);
    if (!out.includes(theme)) out.push(theme);
  }
  return out;
}

function parseActions(actions, shotName) {
  if (actions === undefined) return [];
  if (!Array.isArray(actions)) fail(`shot '${shotName}': actions must be an array`);
  return actions.map((a, i) => {
    if (!a || typeof a !== "object") fail(`shot '${shotName}': action ${i} must be an object`);
    if (a.type === "click") {
      if (typeof a.selector !== "string" || !a.selector) fail(`shot '${shotName}': click action needs a selector`);
      return { type: "click", selector: a.selector };
    }
    if (a.type === "scroll") {
      if (typeof a.selector !== "string" || !a.selector) fail(`shot '${shotName}': scroll action needs a selector`);
      return { type: "scroll", selector: a.selector };
    }
    if (a.type === "wait") {
      const ms = Number(a.ms);
      if (!Number.isFinite(ms) || ms < 0 || ms > 60000) fail(`shot '${shotName}': wait action needs ms 0-60000`);
      return { type: "wait", ms };
    }
    if (a.type === "wait_for") {
      if (typeof a.selector !== "string" || !a.selector) fail(`shot '${shotName}': wait_for action needs a selector`);
      return { type: "wait_for", selector: a.selector };
    }
    fail(`shot '${shotName}': unknown action type '${a.type}' (allowed: click, scroll, wait, wait_for)`);
    return null;
  });
}

export function parseShots(input) {
  const raw = String(input ?? "").trim();
  if (!raw) fail("shots must not be empty");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    fail(`shots is not valid JSON: ${e.message}`);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) fail("shots must be a non-empty JSON array");
  const names = new Set();
  return parsed.map((s, i) => {
    if (!s || typeof s !== "object") fail(`shot ${i} must be an object`);
    if (typeof s.name !== "string" || !NAME_RE.test(s.name)) {
      fail(`shot ${i}: bad name '${s.name}' (lowercase letters, digits, hyphens)`);
    }
    if (names.has(s.name)) fail(`duplicate shot name '${s.name}'`);
    names.add(s.name);
    const hasUrl = typeof s.url === "string" && s.url.length > 0;
    const path = s.path === undefined ? "/" : s.path;
    if (!hasUrl && (typeof path !== "string" || !path.startsWith("/"))) {
      fail(`shot '${s.name}': path must start with '/' when no url is given`);
    }
    if (s.selector !== undefined && (typeof s.selector !== "string" || !s.selector)) {
      fail(`shot '${s.name}': selector must be a non-empty string`);
    }
    if (s.wait_ms !== undefined) {
      const ms = Number(s.wait_ms);
      if (!Number.isFinite(ms) || ms < 0 || ms > 60000) fail(`shot '${s.name}': wait_ms must be 0-60000`);
    }
    return {
      name: s.name,
      path: hasUrl ? undefined : path,
      url: hasUrl ? s.url : undefined,
      selector: s.selector,
      wait_ms: s.wait_ms,
      actions: parseActions(s.actions, s.name),
    };
  });
}

export function shotFilename(shotName, viewportName, theme) {
  return `${shotName}-${viewportName}-${theme}.png`;
}

export function resolveTargetUrl(baseUrl, shot) {
  if (shot.url) return shot.url;
  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    fail(`bad base url '${baseUrl}'`);
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") {
    fail(`base url '${baseUrl}' must be http(s)`);
  }
  // A shot path is relative to the site the base points at, NOT to
  // the origin root: new URL("/x", base) resolves against the origin
  // and drops the base's own path, so a project Pages site (which
  // lives under /<repo>/) would be shot at the bare user-site root —
  // which 404s. Join the path onto the base's path instead.
  const basePath = base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`;
  const shotPath = shot.path.replace(/^\//, "");
  return new URL(basePath + shotPath, base).toString();
}

export function parseWaitMs(input, fallback) {
  if (input === undefined || input === "") return fallback;
  const ms = Number(input);
  if (!Number.isFinite(ms) || ms < 0 || ms > 30000) fail(`wait_ms must be 0-30000, got '${input}'`);
  return ms;
}

export function parseRetryAttempts(input, fallback) {
  if (input === undefined || input === "") return fallback;
  const n = Number(input);
  if (!Number.isInteger(n) || n < 1 || n > 10) fail(`retry-attempts must be 1-10, got '${input}'`);
  return n;
}

export function parseRetryDelayMs(input, fallback) {
  if (input === undefined || input === "") return fallback;
  const ms = Number(input);
  if (!Number.isFinite(ms) || ms < 0 || ms > 120000) fail(`retry-delay-ms must be 0-120000, got '${input}'`);
  return ms;
}

export function parseFullPage(input) {
  if (input === undefined || input === "") return false;
  return String(input).toLowerCase() === "true";
}
