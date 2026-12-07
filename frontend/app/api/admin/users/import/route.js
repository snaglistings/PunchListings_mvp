/**
 * POST /api/admin/users/import
 * Import users from CSV or JSON. Requires admin JWT.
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
  return user?.role === 'admin' ? user : null;
}

const VALID_ROLES = new Set(['client', 'pro']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCSV(content) {
  const lines = content.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return { rows: [], error: 'CSV must have a header row + at least one data row' };
  const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const allowedHeaders=new Set(['name','email','role','password','phone','businessname']);
  if(new Set(headers).size!==headers.length||headers.some(h=>!allowedHeaders.has(h)))return {rows:[],error:'Unsupported or duplicate CSV header'};
  let malformed=false;
  const rows = lines.slice(1).map((line, i) => {
    const vals = [];
    let cur = '', inQ = false;
    for (let c = 0; c < line.length; c++) {
      if (line[c] === '"') { inQ = !inQ; continue; }
      if (line[c] === ',' && !inQ) { vals.push(cur); cur = ''; continue; }
      cur += line[c];
    }
    vals.push(cur);
    if(inQ||vals.length!==headers.length)malformed=true;
    const row = Object.create(null);
    headers.forEach((h, idx) => { row[h] = (vals[idx] || '').trim(); });
    row._lineNum = i + 2; // +2 for header + 1-based
    return row;
  });
  return malformed?{rows:[],error:'Malformed CSV row'}:{rows};
}

function parseJSON(content) {
  try {
    const arr = JSON.parse(content);
    if (!Array.isArray(arr)) return { rows: [], error: 'JSON must be an array of user objects' };
    if(arr.some(r=>!r||typeof r!=='object'||Array.isArray(r)))return {rows:[],error:'JSON rows must be user objects'};
    return { rows: arr.map((r, i) => ({ ...r, _lineNum: i + 1 })) };
  } catch (e) {
    return { rows: [], error: 'Invalid JSON' };
  }
}

function validateRow(row) {
  const errors = [];
  // Imports create local credentials only, never provider identities or trusted verification.
  const allowed=new Set(['name','email','role','password','phone','businessName','businessname','_lineNum']);
  if(Object.keys(row).some(k=>!allowed.has(k)))errors.push('Unsupported import field');
  for(const field of ['name','email','role','password','phone','businessName','businessname'])if(row[field]!=null&&typeof row[field]!=='string')errors.push(field+' must be text');
  if(row.businessName!=null&&row.businessname!=null&&row.businessName!==row.businessname)errors.push('Conflicting business name fields');
  if(errors.length)return errors;
  if((row.name||'').length>120||(row.email||'').length>254||(row.phone||'').length>40||((row.businessName||row.businessname)||'').length>200)errors.push('Field exceeds maximum length');
  if (!row.name?.trim()) errors.push('name is required');
  if (!row.email?.trim()) errors.push('email is required');
  else if (!EMAIL_RE.test(row.email.trim())) errors.push('email format invalid');
  if (!row.role?.trim()) errors.push('role is required');
  else if (!VALID_ROLES.has(row.role.trim().toLowerCase())) errors.push(`role must be 'client' or 'pro'`);
  if (!row.password?.trim()) errors.push('password is required');
  else if (row.password.trim().length < 8 || Buffer.byteLength(row.password.trim(),'utf8')>72) errors.push('password must be at least 8 characters and at most 72 UTF-8 bytes');
  return errors;
}

export async function POST(req) {
  try {
    const D = await db();
    const admin = await requireAdmin(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);

    const body = await req.json();
    if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.content!=='string'||body.content.length>1000000|| (body.format!==undefined&&typeof body.format!=='string')||(body.dryRun!==undefined&&typeof body.dryRun!=='boolean'))return json({error:'Invalid import request'},400);
    const format = (body.format || 'json').toLowerCase();
    if(!['csv','json'].includes(format))return json({error:'Invalid import format'},400);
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
    const seenEmails=new Set();

    for (const row of rows) {
      const errors = validateRow(row);
      if (errors.length > 0) {
        results.push({ line: row._lineNum, email: typeof row.email==='string'?row.email.slice(0,254):'?', status: 'error', errors });
        continue;
      }
      const email = row.email.trim().toLowerCase();
      if(seenEmails.has(email)){results.push({line:row._lineNum,email,status:'skipped',reason:'Duplicate email in import'});continue;}
      seenEmails.add(email);
      const escaped=email.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
      const existing = await D.collection('users').findOne({ email:{$regex:'^'+escaped+'$',$options:'i'} });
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
          businessName: (row.businessName||row.businessname)?.trim() || user.name,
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
    return json({ error: 'Import failed; review existing accounts before retrying' }, 500);
  }
}
