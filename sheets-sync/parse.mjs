// Parse the content Sheet's published CSV and build the content.json
// the site reads as its fallback.
//
// The contract is the WhenWhere one, verified byte-for-byte against the
// live files (docs/content.csv -> content.json, 137 keys):
//   CSV header: key,text,image,alt
//   JSON shape: { "key": { "text": "...", "image": "...", "alt": "..." } }
//   Empty fields are OMITTED, never written as "" — the live file's
//   entries are either { "text" } or { "image", "alt" }, never all three.
//   Field order follows the CSV columns: text, image, alt.
//   Key order follows the CSV row order; JSON is 2-space indented with
//   a trailing newline.
// The CSV parser is the site's own parseCSV, ported verbatim (BOM strip,
// quoted fields with "" escapes, CRLF/LF rows) — the same input must
// mean the same thing in the browser and in the sync.

export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQ = false;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (inQ) {
      if (c === '"' && n === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQ = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && n === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  row.push(field);
  if (row.length > 1 || row[0] !== "") rows.push(row);
  return rows;
}

// Rows (with header row) -> content map. Throws on a duplicate key:
// two rows fighting over one key must be fixed in the Sheet, not
// silently resolved by "last one wins".
export function rowsToContent(rows) {
  const map = {};
  for (let idx = 1; idx < rows.length; idx++) {
    const r = rows[idx];
    const key = (r[0] || "").trim();
    if (!key) continue;
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      throw new Error(`duplicate key "${key}" in content CSV (row ${idx + 1})`);
    }
    const entry = {};
    for (const [name, val] of [
      ["text", r[1]],
      ["image", r[2]],
      ["alt", r[3]],
    ]) {
      const v = (val || "").trim();
      if (v) entry[name] = v;
    }
    map[key] = entry;
  }
  return map;
}

export function contentToJson(map) {
  return JSON.stringify(map, null, 2) + "\n";
}

export function csvToContentJson(text) {
  return contentToJson(rowsToContent(parseCSV(text)));
}
