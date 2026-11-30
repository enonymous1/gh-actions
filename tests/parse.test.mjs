import test from "node:test";
import assert from "node:assert/strict";
import {
  parseFullPage,
  parseRetryAttempts,
  parseRetryDelayMs,
  parseShots,
  parseThemes,
  parseViewports,
  parseWaitMs,
  resolveTargetUrl,
  shotFilename,
} from "../screenshot/parse.mjs";

test("parseViewports: default desktop + mobile", () => {
  assert.deepEqual(parseViewports("desktop:1280x800,mobile:390x844"), [
    { name: "desktop", width: 1280, height: 800, isMobile: false },
    { name: "mobile", width: 390, height: 844, isMobile: true },
  ]);
});

test("parseViewports: rejects bad sizes and duplicates", () => {
  assert.throws(() => parseViewports("desktop:1280"), /bad viewport size/);
  assert.throws(() => parseViewports("desktop:100x800"), /out of range/);
  assert.throws(() => parseViewports("desktop:1280x800,desktop:800x600"), /duplicate viewport/);
  assert.throws(() => parseViewports(""), /must not be empty/);
});

test("parseThemes: light + dark only, deduped", () => {
  assert.deepEqual(parseThemes("light,dark"), ["light", "dark"]);
  assert.deepEqual(parseThemes("dark,dark,light"), ["dark", "light"]);
  assert.throws(() => parseThemes("sepia"), /bad theme/);
});

test("parseShots: defaults, click action, selector", () => {
  const shots = parseShots(
    '[{"name":"home","path":"/"},'
      + '{"name":"demo","path":"/demo","selector":"#demo","wait_ms":500,'
      + '"actions":[{"type":"click","selector":"#demo-btn"},{"type":"wait","ms":100}]}]',
  );
  assert.equal(shots.length, 2);
  assert.equal(shots[0].path, "/");
  assert.equal(shots[0].actions.length, 0);
  assert.equal(shots[1].selector, "#demo");
  assert.deepEqual(shots[1].actions[0], { type: "click", selector: "#demo-btn" });
  const scrolled = parseShots(
    '[{"name":"a","path":"/","selector":"#sec",'
      + '"actions":[{"type":"scroll","selector":"#sec"},{"type":"wait","ms":2000}]}]',
  );
  assert.deepEqual(scrolled[0].actions, [
    { type: "scroll", selector: "#sec" },
    { type: "wait", ms: 2000 },
  ]);
  assert.throws(
    () => parseShots('[{"name":"a","path":"/","actions":[{"type":"scroll"}]}]'),
    /scroll action needs a selector/,
  );
});

test("parseShots: rejects bad names, paths, actions", () => {
  assert.throws(() => parseShots("not json"), /not valid JSON/);
  assert.throws(() => parseShots("[]"), /non-empty/);
  assert.throws(() => parseShots('[{"name":"Home","path":"/"}]'), /bad name/);
  assert.throws(() => parseShots('[{"name":"a","path":"demo"}]'), /must start with/);
  assert.throws(
    () => parseShots('[{"name":"a","path":"/","actions":[{"type":"hover"}]}]'),
    /unknown action type/,
  );
  assert.throws(
    () => parseShots('[{"name":"a","path":"/"},{"name":"a","path":"/"}]'),
    /duplicate shot name/,
  );
});

test("shotFilename and resolveTargetUrl", () => {
  assert.equal(shotFilename("home", "mobile", "dark"), "home-mobile-dark.png");
  // A shot path joins onto the base's path — it must NOT resolve
  // against the origin root (that drops a project Pages site's
  // /<repo>/ prefix and shoots the bare user-site root instead).
  assert.equal(
    resolveTargetUrl("https://example.com/base/", { path: "/about" }),
    "https://example.com/base/about",
  );
  assert.equal(
    resolveTargetUrl("https://enonymous1.github.io/whenwhere-drone-light-shows/", { path: "/" }),
    "https://enonymous1.github.io/whenwhere-drone-light-shows/",
  );
  assert.equal(
    resolveTargetUrl("https://enonymous1.github.io/whenwhere-drone-light-shows", { path: "/" }),
    "https://enonymous1.github.io/whenwhere-drone-light-shows/",
  );
  assert.equal(
    resolveTargetUrl("https://example.com/", { url: "https://other.example/x" }),
    "https://other.example/x",
  );
  assert.throws(() => resolveTargetUrl("ftp://example.com/", { path: "/" }), /must be http/);
});

test("parseWaitMs and parseFullPage", () => {
  assert.equal(parseWaitMs(undefined, 2500), 2500);
  assert.equal(parseWaitMs("100", 2500), 100);
  assert.throws(() => parseWaitMs("-1", 2500), /wait_ms/);
  assert.equal(parseFullPage("true"), true);
  assert.equal(parseFullPage("false"), false);
  assert.equal(parseFullPage(undefined), false);
});

test("parseRetryAttempts and parseRetryDelayMs", () => {
  assert.equal(parseRetryAttempts(undefined, 4), 4);
  assert.equal(parseRetryAttempts("1", 4), 1);
  assert.equal(parseRetryAttempts("10", 4), 10);
  assert.throws(() => parseRetryAttempts("0", 4), /retry-attempts/);
  assert.throws(() => parseRetryAttempts("11", 4), /retry-attempts/);
  assert.throws(() => parseRetryAttempts("2.5", 4), /retry-attempts/);
  assert.equal(parseRetryDelayMs(undefined, 30000), 30000);
  assert.equal(parseRetryDelayMs("0", 30000), 0);
  assert.throws(() => parseRetryDelayMs("-1", 30000), /retry-delay-ms/);
  assert.throws(() => parseRetryDelayMs("120001", 30000), /retry-delay-ms/);
});
