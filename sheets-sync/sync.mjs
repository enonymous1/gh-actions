// Fetch a published Google Sheet CSV and write content.json for the
// site to read as its fallback.
//
// Usage:
//   node sheets-sync/sync.mjs --csv-url "https://docs.google.com/spreadsheets/d/e/.../pub?gid=0&single=true&output=csv" \
//     --output content.json
// Env equivalents: SHEET_CSV_URL, SYNC_OUTPUT.
// Writes the file only when the bytes change, and prints
// "changed" or "unchanged" so the workflow can commit only on change.
// Exits non-zero on a fetch failure or a duplicate key — a failed sync
// must never write a half file.
import { readFileSync, writeFileSync } from "node:fs";
import { csvToContentJson } from "./parse.mjs";

function argValue(argv, name, envName, fallback) {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] !== undefined) return argv[i + 1];
  if (process.env[envName] !== undefined && process.env[envName] !== "") {
    return process.env[envName];
  }
  return fallback;
}

async function main() {
  const argv = process.argv.slice(2);
  const csvUrl = argValue(argv, "--csv-url", "SHEET_CSV_URL", "");
  if (!csvUrl) throw new Error("missing --csv-url (or SHEET_CSV_URL)");
  const output = argValue(argv, "--output", "SYNC_OUTPUT", "content.json");

  // The published Sheet URL 307-redirects to a per-document
  // googleusercontent.com host (the drone site's CSP catch) — fetch
  // follows redirects by default, so the redirect is fine here.
  const response = await fetch(csvUrl, { redirect: "follow" });
  if (!response.ok) {
    throw new Error(`fetch ${csvUrl} failed: HTTP ${response.status}`);
  }
  const text = await response.text();
  const json = csvToContentJson(text);

  let existing = null;
  try {
    existing = readFileSync(output, "utf8");
  } catch {
    existing = null;
  }
  if (existing === json) {
    console.log(`unchanged: ${output}`);
    return;
  }
  writeFileSync(output, json);
  console.log(`changed: wrote ${output}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
