import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  contentToJson,
  csvToContentJson,
  parseCSV,
  rowsToContent,
} from "../sheets-sync/parse.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = join(root, "tests", "fixtures", "whenwhere");

async function loadFixture(name) {
  return readFile(join(fixtures, name), "utf8");
}

test("parseCSV: quoted commas, escaped quotes, CRLF, BOM, blank rows", () => {
  const text =
    '\uFEFFkey,text,image,alt\r\n' +
    'a,"hello, world",,\r\n' +
    'b,"say ""hi""",img.jpg,"An ""alt"""\r\n' +
    'c,plain,,\n' +
    '\n' +
    'd,trailing,,\r\n';
  assert.deepEqual(parseCSV(text), [
    ["key", "text", "image", "alt"],
    ["a", "hello, world", "", ""],
    ["b", 'say "hi"', "img.jpg", 'An "alt"'],
    ["c", "plain", "", ""],
    ["d", "trailing", "", ""],
  ]);
});

test("rowsToContent: omits empty fields, trims, skips blank keys", () => {
  const map = rowsToContent([
    ["key", "text", "image", "alt"],
    ["  a  ", "  Hello  ", "  ", ""],
    ["img-1", "", "assets/x.jpg", "  A photo  "],
    ["", "no key", "", ""],
  ]);
  assert.deepEqual(map, {
    a: { text: "Hello" },
    "img-1": { image: "assets/x.jpg", alt: "A photo" },
  });
});

test("rowsToContent: duplicate key is an error, not last-one-wins", () => {
  assert.throws(
    () =>
      rowsToContent([
        ["key", "text", "image", "alt"],
        ["a", "one", "", ""],
        ["a", "two", "", ""],
      ]),
    /duplicate key "a"/,
  );
});

test("contentToJson: 2-space indent, trailing newline", () => {
  assert.equal(contentToJson({ a: { text: "Hi" } }), '{\n  "a": {\n    "text": "Hi"\n  }\n}\n');
});

test("round trip: real WhenWhere content.csv reproduces content.json byte-for-byte", async () => {
  const csv = await loadFixture("content.csv");
  const live = await loadFixture("content.json");
  assert.equal(csvToContentJson(csv), live);
});

function runSync(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, "sheets-sync", "sync.mjs"), ...args], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

test("sync: fetches a CSV over HTTP, writes the JSON, second run is unchanged", async () => {
  const csv = await loadFixture("content.csv");
  const live = await loadFixture("content.json");
  const dir = await mkdtemp(join(tmpdir(), "sheets-sync-"));
  const outPath = join(dir, "content.json");
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/csv" });
    res.end(csv);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/pub?gid=0&single=true&output=csv`;
  try {
    const first = await runSync(["--csv-url", url, "--output", outPath]);
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /changed: wrote/);
    assert.equal(await readFile(outPath, "utf8"), live);
    const second = await runSync(["--csv-url", url, "--output", outPath]);
    assert.equal(second.code, 0, second.err);
    assert.match(second.out, /unchanged:/);
  } finally {
    server.close();
  }
});

test("sync: a non-OK response fails without writing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sheets-sync-"));
  const outPath = join(dir, "content.json");
  const server = createServer((req, res) => {
    res.writeHead(404);
    res.end("Not Found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/pub`;
  try {
    const run = await runSync(["--csv-url", url, "--output", outPath]);
    assert.notEqual(run.code, 0);
    assert.match(run.err, /HTTP 404/);
    await assert.rejects(readFile(outPath, "utf8"));
  } finally {
    server.close();
  }
});

test("sync: a duplicate key fails without writing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sheets-sync-"));
  const outPath = join(dir, "content.json");
  const csv = "key,text,image,alt\na,one,,\na,two,,\n";
  const server = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/csv" });
    res.end(csv);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/pub`;
  try {
    const run = await runSync(["--csv-url", url, "--output", outPath]);
    assert.notEqual(run.code, 0);
    assert.match(run.err, /duplicate key "a"/);
    await assert.rejects(readFile(outPath, "utf8"));
  } finally {
    server.close();
  }
});

test("sync: missing --csv-url fails", async () => {
  const run = await runSync(["--output", join(await mkdtemp(join(tmpdir(), "sheets-sync-")), "content.json")]);
  assert.notEqual(run.code, 0);
  assert.match(run.err, /missing --csv-url/);
});
