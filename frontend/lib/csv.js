/**
 * lib/csv.js — tiny dependency-free CSV parse/serialize + request row reader.
 * Used by the admin bulk import/export endpoints.
 */

/** Parse CSV text into an array of row objects keyed by the header row. */
export function parseCsv(text) {
  const s = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  if (!rows.length) return [];

  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1)
    .filter((r) => r.some((v) => String(v).trim() !== ''))
    .map((r) => {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = (r[idx] ?? '').trim(); });
      return obj;
    });
}

/** Serialize an array of objects to CSV using the given ordered columns. */
export function toCsv(rows, columns) {
  const esc = (v) => {
    const str = v == null ? '' : String(v);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const head = columns.join(',');
  const body = (rows || []).map((r) => columns.map((c) => esc(r[c])).join(',')).join('\n');
  return `${head}\n${body}`;
}

/**
 * Extract import rows from a request. Accepts:
 *   - JSON array body:                 [ {..}, {..} ]
 *   - JSON object:                     { rows: [..] } | { csv: "<text>" } | { data: "<text>" }
 *   - raw text/CSV body
 */
export async function rowsFromRequest(req) {
  const ct = req.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const body = await req.json().catch(() => null);
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.rows)) return body.rows;
    if (typeof body?.csv === 'string') return parseCsv(body.csv);
    if (typeof body?.data === 'string') return parseCsv(body.data);
    return [];
  }
  const text = await req.text().catch(() => '');
  return parseCsv(text);
}
