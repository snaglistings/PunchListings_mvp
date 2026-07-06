/**
 * POST /api/admin/users/import
 * Import users from CSV or JSON. Requires admin JWT or x-actor-id.
 *
 * Body: { format: 'csv'|'json', content: string, dryRun?: boolean }
 *
 * CSV expected header row: name,email,role,password[,phone,businessName]
 * JSON expected: array of { name, email, role, password, phone?, businessName? }
 *
 * Returns: { ok, imported, skipped, errors, preview (dryRun only) }
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { logAudit, ipFromReq } from '@/lib/audit';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';

async function requireAdmin(req, D) {
  const user = await getUserFromRequest(req, D);
  if (user?.role === 'admin') return user;
  const actorId = req.headers.get('x-actor-id') || '';
  if (!actorId) return null;
  const u = await D.collection('users').findOne({ id: actorId });
  return u?.role === 'admin' ? u : null;
}

const VALID_ROLES = new Set(['client', 'pro']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCSV(content) {
  const lines = content.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return { rows: [], error: 'CSV must have a header row + at least one data row' };
  const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const rows = lines.slice(1).map((line, i) => {
    const vals = [];
    let cur = '', inQ = false;
    for (let c = 0; c < line.length; c++) {
      if (line[c] === '"') { inQ = !inQ; continue; }
      if (line[c] === ',' && !inQ) { vals.push(cur); cur = ''; continue; }
      cur += line[c];
    }
    vals.push(cur);
    const row = {};
    headers.forEach((h, idx) => { row[h] = (vals[idx] || '').trim(); });
    row._lineNum = i + 2; // +2 for header + 1-based
    return row;
  });
  return { rows };
}

function parseJSON(content) {
  try {
    const arr = JSON.parse(content);
    if (!Array.isArray(arr)) return { rows: [], error: 'JSON must be an array of user objects' };
    return { rows: arr.map((r, i) => ({ ...r, _lineNum: i + 1 })) };
  } catch (e) {
    return { rows: [], error: 'Invalid JSON: ' + e.message };
  }
}

function validateRow(row) {
  const errors = [];
  if (!row.name?.trim()) errors.push('name is required');
  if (!row.email?.trim()) errors.push('email is required');
  else if (!EMAIL_RE.test(row.email.trim())) errors.push('email format invalid');
  if (!row.role?.trim()) errors.push('role is required');
  else if (!VALID_ROLES.has(row.role.trim().toLowerCase())) errors.push(`role must be 'client' or 'pro'`);
  if (!row.password?.trim()) errors.push('password is required');
  else if (row.password.trim().length < 6) errors.push('password must be at least 6 chars');
  return errors;
}

export async function POST(req) {
  try {
    const D = await db();
    const admin = await requireAdmin(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);

    const body = await req.json();
    const format = (body.format || 'json').toLowerCase();
    const dryRun = !!body.dryRun;
    const content = body.content || '';

    if (!content.trim()) return json({ error: 'content is required' }, 400);

    const { rows, error: parseError } = format === 'csv' ? parseCSV(content) : parseJSON(content);
    if (parseError) return json({ error: parseError }, 400);
    if (rows.length === 0) return json({ error: 'No rows found in input' }, 400);
    if (rows.length > 500) return json({ error: 'Max 500 rows per import' }, 400);

    // Validate all rows first
    const results = [];
    const validRows = [];

    for (const row of rows) {
      const errors = validateRow(row);
      if (errors.length > 0) {
        results.push({ line: row._lineNum, email: row.email || '?', status: 'error', errors });
        continue;
      }
      const email = row.email.trim().toLowerCase();
      const existing = await D.collection('users').findOne({ email });
      if (existing) {
        results.push({ line: row._lineNum, email, status: 'skipped', reason: 'email already exists' });
        continue;
      }
      validRows.push({ ...row, email });
      results.push({ line: row._lineNum, email, status: dryRun ? 'would-import' : 'imported' });
    }

    const imported = results.filter(r => r.status === 'imported' || r.status === 'would-import').length;
    const skipped  = results.filter(r => r.status === 'skipped').length;
    const errored  = results.filter(r => r.status === 'error').length;

    if (dryRun) {
      return json({ ok: true, dryRun: true, total: rows.length, wouldImport: imported, skipped, errors: errored, preview: results });
    }

    // Actually import
    let actualImported = 0;
    for (const row of validRows) {
      const hashed = await bcrypt.hash(row.password.trim(), 10);
      const now = new Date();
      const user = {
        id: uuidv4(),
        name: row.name.trim(),
        email: row.email,
        password: hashed,
        role: row.role.trim().toLowerCase(),
        phone: row.phone?.trim() || '',
        status: 'active',
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      };
      await D.collection('users').insertOne(user);

      // Create profile stub
      if (user.role === 'pro') {
        await D.collection('pro_profiles').insertOne({
          id: uuidv4(), userId: user.id,
          businessName: row.businessName?.trim() || user.name,
          ownerName: user.name, createdAt: now, updatedAt: now,
        });
      } else if (user.role === 'client') {
        await D.collection('client_profiles').insertOne({
          id: uuidv4(), userId: user.id, createdAt: now, updatedAt: now,
        });
      }
      actualImported++;
    }

    await logAudit(D, {
      actorId: admin.id, actorRole: 'admin',
      action: 'users.import',
      target: { type: 'users', count: actualImported },
      after: { imported: actualImported, skipped, errors: errored },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') || '',
    });

    return json({ ok: true, imported: actualImported, skipped, errors: errored, results });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
