'use client';

/**
 * Full-featured admin Users tab.
 * - Lists all users (search + role filter)
 * - Export CSV / JSON
 * - Import CSV / JSON (with dry-run preview)
 * - Edit role / moderator flag / status via inline row actions
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Download, Upload, Users, Search, Check, X, Loader2, ChevronDown, ChevronUp, AlertTriangle, RefreshCw, Shield, Pencil } from 'lucide-react';

const ROLE_COLORS = { admin: 'default', subAdmin: 'default', moderator: 'secondary', pro: 'secondary', client: 'outline' };
const STATUS_COLORS = { active: 'default', suspended: 'destructive', pending: 'secondary' };
const ALL_ROLES = ['client', 'pro', 'moderator', 'subAdmin', 'admin'];

export default function UsersTab({ adminId, canViewPhoneDiagnostics = false }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [phoneDiagnostics, setPhoneDiagnostics] = useState(null);
  const [phoneDiagnosticsLoading, setPhoneDiagnosticsLoading] = useState(false);
  const [phoneCorrectionTarget, setPhoneCorrectionTarget] = useState(null);
  const [phoneCorrectionValue, setPhoneCorrectionValue] = useState('');
  const [phoneIdentityConfirmed, setPhoneIdentityConfirmed] = useState(false);
  const [phoneCorrectionSaving, setPhoneCorrectionSaving] = useState(false);
  // Edit dialog
  const [editUser, setEditUser] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  // Import dialog state
  const [importOpen, setImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState('csv');
  const [importContent, setImportContent] = useState('');
  const [importDryRun, setImportDryRun] = useState(true);
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/users', { headers: { 'x-actor-id': adminId } });
      if (!res.ok) { toast.error('Failed to load users — check admin role'); return; }
      const data = await res.json();
      setUsers(Array.isArray(data) ? data : []);
    } catch { toast.error('Network error loading users'); }
    finally { setLoading(false); }
  }, [adminId]);

  useEffect(() => { load(); }, [load]);

  const loadPhoneDiagnostics = async ({ after = '', restart = false } = {}) => {
    if (!canViewPhoneDiagnostics) return;
    setPhoneDiagnosticsLoading(true);
    if (restart) setPhoneDiagnostics(null);
    try {
      const params = new URLSearchParams({
        diagnostics: 'phone-mismatches',
        limit: '200',
      });
      if (after) params.set('after', after);
      const res = await fetch(`/api/admin/users?${params}`, {
        headers: { 'x-actor-id': adminId },
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Phone diagnostic failed');
        return;
      }
      setPhoneDiagnostics((previous) => ({
        scanned: (restart ? 0 : previous?.scanned || 0) + data.scanned,
        mismatches: (restart ? [] : previous?.mismatches || []).concat(data.mismatches),
        mismatchCount: (restart ? 0 : previous?.mismatchCount || 0) + data.mismatchCount,
        ambiguousAccountCount: (restart ? 0 : previous?.ambiguousAccountCount || 0) + data.ambiguousAccountCount,
        ambiguousProfileCount: (restart ? 0 : previous?.ambiguousProfileCount || 0) + data.ambiguousProfileCount,
        hasMore: data.hasMore,
        nextAfter: data.nextAfter,
      }));
    } catch {
      toast.error('Phone diagnostic failed');
    } finally {
      setPhoneDiagnosticsLoading(false);
    }
  };

  const openPhoneCorrection = (item) => {
    setPhoneCorrectionTarget(item);
    setPhoneCorrectionValue('');
    setPhoneIdentityConfirmed(false);
  };

  const closePhoneCorrection = () => {
    if (phoneCorrectionSaving) return;
    setPhoneCorrectionTarget(null);
    setPhoneCorrectionValue('');
    setPhoneIdentityConfirmed(false);
  };

  const savePhoneCorrection = async () => {
    if (!phoneCorrectionTarget || !phoneIdentityConfirmed || !phoneCorrectionValue.trim()) return;
    setPhoneCorrectionSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(phoneCorrectionTarget.clientId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify({
          action: 'correct-client-phone',
          phone: phoneCorrectionValue,
          identityConfirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Phone correction failed');
        return;
      }
      toast.success('Client phone records corrected');
      setPhoneCorrectionTarget(null);
      setPhoneCorrectionValue('');
      setPhoneIdentityConfirmed(false);
      await loadPhoneDiagnostics({ restart: true });
    } catch {
      toast.error('Phone correction failed');
    } finally {
      setPhoneCorrectionSaving(false);
    }
  };

  // ── Filtering ──────────────────────────────────────────────────────────────
  const filtered = users.filter(u => {
    const matchRole = roleFilter === 'all' || u.role === roleFilter;
    const q = search.toLowerCase();
    const matchSearch = !q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
    return matchRole && matchSearch;
  });

  // ── Export ─────────────────────────────────────────────────────────────────
  const exportUsers = async (fmt) => {
    try {
      const res = await fetch(`/api/admin/users/export?format=${fmt}`, {
        headers: { 'x-actor-id': adminId },
      });
      if (!res.ok) { toast.error('Export failed'); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `punchlistings-users-${new Date().toISOString().slice(0, 10)}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported as ${fmt.toUpperCase()}`);
    } catch { toast.error('Export failed'); }
  };

  // ── Import ─────────────────────────────────────────────────────────────────
  const onFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fmt = file.name.endsWith('.csv') ? 'csv' : 'json';
    setImportFormat(fmt);
    const reader = new FileReader();
    reader.onload = (ev) => setImportContent(ev.target.result || '');
    reader.readAsText(file);
  };

  const runImport = async () => {
    if (!importContent.trim()) { toast.error('No content to import'); return; }
    setImportLoading(true);
    setImportResult(null);
    try {
      const res = await fetch('/api/admin/users/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify({ format: importFormat, content: importContent, dryRun: importDryRun }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Import failed'); return; }
      setImportResult(data);
      if (!importDryRun && data.imported > 0) {
        toast.success(`Imported ${data.imported} user${data.imported === 1 ? '' : 's'}`);
        load();
      }
    } catch { toast.error('Network error'); }
    finally { setImportLoading(false); }
  };

  const closeImport = () => {
    setImportOpen(false);
    setImportContent('');
    setImportResult(null);
    setImportDryRun(true);
    if (fileRef.current) fileRef.current.value = '';
  };

  const CSV_TEMPLATE = `name,email,role,password,phone
Jane Smith,jane@example.com,client,password123,555-0100
Bob Wrench,bob@example.com,pro,password123,555-0200`;

  // ── Edit user ──────────────────────────────────────────────────────────────
  const openEdit = (u) => { setEditUser(u); setEditForm({ name: u.name || '', role: u.role, status: u.status || 'active', isModerator: !!u.isModerator }); };
  const saveEdit = async () => {
    if (!editUser) return;
    setEditSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${editUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Save failed'); return; }
      toast.success('User updated');
      setEditUser(null);
      load();
    } finally { setEditSaving(false); }
  };

  return (
    <div className="space-y-4" data-testid="admin-users-tab">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              className="pl-8 h-8 text-sm"
              placeholder="Search name or email…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              data-testid="users-search"
            />
          </div>
          <Select value={roleFilter} onValueChange={setRoleFilter}>
            <SelectTrigger className="w-32 h-8 text-sm" data-testid="users-role-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              <SelectItem value="client">Client</SelectItem>
              <SelectItem value="pro">Pro</SelectItem>
              <SelectItem value="moderator">Moderator</SelectItem>
              <SelectItem value="subAdmin">Sub Admin</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground whitespace-nowrap">{filtered.length} of {users.length}</span>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading} data-testid="users-refresh-btn">
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => exportUsers('csv')} data-testid="users-export-csv-btn">
            <Download className="h-3.5 w-3.5 mr-1.5" />CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => exportUsers('json')} data-testid="users-export-json-btn">
            <Download className="h-3.5 w-3.5 mr-1.5" />JSON
          </Button>
          <Button size="sm" className="btn-primary" onClick={() => setImportOpen(true)} data-testid="users-import-btn">
            <Upload className="h-3.5 w-3.5 mr-1.5" />Import
          </Button>
        </div>
      </div>

      {canViewPhoneDiagnostics && (
        <Card className="card-soft p-4 space-y-3" data-testid="client-phone-diagnostics">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-sm">Client phone consistency</h3>
              <p className="text-xs text-muted-foreground">
                Read-only check. Formatting is normalized; one-sided results mean the other record is missing a valid number. Phone numbers are never shown.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadPhoneDiagnostics({ restart: true })}
              disabled={phoneDiagnosticsLoading}
              data-testid="phone-mismatch-scan"
            >
              {phoneDiagnosticsLoading ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
              Run check
            </Button>
          </div>

          {phoneDiagnostics && (
            <div className="space-y-3" aria-live="polite">
              <p className="text-sm" data-testid="phone-mismatch-summary">
                Scanned {phoneDiagnostics.scanned} client accounts; {phoneDiagnostics.mismatchCount} need review.
              </p>
              {phoneDiagnostics.mismatchCount === 0 && (
                <p className="text-sm text-muted-foreground">
                  {phoneDiagnostics.hasMore
                    ? 'No differences in this batch. More client accounts remain to scan.'
                    : 'No stored phone differences found.'}
                </p>
              )}
              {(phoneDiagnostics.ambiguousAccountCount > 0 || phoneDiagnostics.ambiguousProfileCount > 0) && (
                <p className="text-xs text-muted-foreground">
                  Skipped {phoneDiagnostics.ambiguousAccountCount} duplicate account identities and {phoneDiagnostics.ambiguousProfileCount} duplicate client profiles.
                </p>
              )}
              {phoneDiagnostics.mismatches.length > 0 && (
                <div className="divide-y rounded-md border" data-testid="phone-mismatch-results">
                  {phoneDiagnostics.mismatches.map((item) => (
                    <div key={item.clientId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{item.name || 'Unnamed client'}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {item.email || 'No email'} · <span className="font-mono">{item.clientId}</span>
                        </div>
                      </div>
                      <Badge variant="secondary">
                        {item.mismatchType === 'different'
                          ? 'Account and profile differ'
                          : item.mismatchType === 'account_only'
                            ? 'Account only; profile missing/invalid'
                            : 'Profile only; account missing/invalid'}
                      </Badge>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openPhoneCorrection(item)}
                        data-testid={`phone-correction-${item.clientId}`}
                      >
                        Correct records
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {phoneDiagnostics.hasMore && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => loadPhoneDiagnostics({ after: phoneDiagnostics.nextAfter })}
                  disabled={phoneDiagnosticsLoading}
                  data-testid="phone-mismatch-next-page"
                >
                  {phoneDiagnosticsLoading ? 'Scanning…' : 'Scan next 200 clients'}
                </Button>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Users list */}
      <Card className="card-soft divide-y overflow-hidden">
        {loading && (
          <div className="p-8 text-center text-muted-foreground text-sm flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />Loading users…
          </div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="p-8 text-center">
            <Users className="h-8 w-8 mx-auto mb-2 text-muted-foreground opacity-40" />
            <p className="text-sm text-muted-foreground">No users found</p>
          </div>
        )}
        {filtered.map(u => (
          <div key={u.id} data-testid={`user-row-${u.id}`}>
            <div role="button" tabIndex={0}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
              onKeyDown={e => { if(e.target===e.currentTarget&&['Enter',' '].includes(e.key)){e.preventDefault();setExpanded(expanded === u.id ? null : u.id);} }}
              onClick={() => setExpanded(expanded === u.id ? null : u.id)}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                  <span className="text-xs font-bold text-primary">{(u.name || u.email || '?')[0].toUpperCase()}</span>
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">{u.name || '—'}</div>
                  <div className="text-xs text-muted-foreground truncate">{u.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {u.isModerator && (
                  <Badge variant="outline" className="text-[10px] gap-0.5">
                    <Shield className="h-2.5 w-2.5" />Mod
                  </Badge>
                )}
                <Badge variant={u.policyStatus?.length===3&&u.policyStatus.every(p=>p.accepted)?'outline':'secondary'}>{u.policyStatus?.length===3&&u.policyStatus.every(p=>p.accepted)?'Current policies accepted':'Historical or missing acceptance'}</Badge>
                <Badge variant={ROLE_COLORS[u.role] || 'secondary'} className="capitalize text-xs">{u.role}</Badge>
                <span className="text-xs text-muted-foreground hidden sm:block">{u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}</span>
                <button onClick={e => { e.stopPropagation(); openEdit(u); }} className="p-1 rounded hover:bg-muted/60" data-testid={`edit-user-${u.id}`}><Pencil className="h-3 w-3 text-muted-foreground" /></button>
                {expanded === u.id ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
              </div>
            </div>
            {expanded === u.id && (
              <div className="px-4 pb-3 pt-1 bg-muted/20 text-xs space-y-1 border-t">
                <div className="grid gap-2 md:grid-cols-3">{(u.policyStatus||[]).map(p=><div key={p.slug} className="border rounded p-2"><strong>{p.title}</strong><div>{p.accepted?'Current acceptance':p.acceptedAt?'Outdated or unverified acceptance':'Not accepted'}</div><div>{p.acceptedAt?new Date(p.acceptedAt).toLocaleString():'No recorded date'}</div><div>Accepted version: {p.acceptedVersion?.slice(0,12)||'—'}</div><div>Current version: {p.version.slice(0,12)}</div></div>)}</div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div><span className="text-muted-foreground">ID</span><div className="font-mono truncate">{u.id}</div></div>
                  <div><span className="text-muted-foreground">Phone</span><div>{u.phone || '—'}</div></div>
                  <div><span className="text-muted-foreground">Status</span>
                    <Badge variant={STATUS_COLORS[u.status] || 'secondary'} className="capitalize text-[10px] mt-0.5">{u.status || 'active'}</Badge>
                  </div>
                  <div><span className="text-muted-foreground">Joined</span><div>{u.createdAt ? new Date(u.createdAt).toLocaleString() : '—'}</div></div>
                </div>
              </div>
            )}
          </div>
        ))}
      </Card>

      {phoneCorrectionTarget && (
        <Dialog
          open={!!phoneCorrectionTarget}
          onOpenChange={(open) => !open && closePhoneCorrection()}
        >
          <DialogContent data-testid="phone-correction-dialog">
            <DialogHeader>
              <DialogTitle>Correct client phone records</DialogTitle>
              <DialogDescription>
                This sets the account and client profile to the same number. Verification is reset for any record whose number changes.
                The change is saved together and recorded in the audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="rounded-md border p-3 text-sm">
                <div className="font-medium">{phoneCorrectionTarget.name || 'Unnamed client'}</div>
                <div className="text-xs text-muted-foreground">{phoneCorrectionTarget.email || 'No email'}</div>
                <div className="font-mono text-xs text-muted-foreground">{phoneCorrectionTarget.clientId}</div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-phone-correction-value">Correct phone number</Label>
                <Input
                  id="client-phone-correction-value"
                  type="tel"
                  autoComplete="off"
                  value={phoneCorrectionValue}
                  onChange={(event) => setPhoneCorrectionValue(event.target.value)}
                  placeholder="Enter the verified number"
                  data-testid="phone-correction-value"
                />
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={phoneIdentityConfirmed}
                  onChange={(event) => setPhoneIdentityConfirmed(event.target.checked)}
                  className="mt-1 h-4 w-4"
                  data-testid="phone-correction-identity-confirmed"
                />
                <span>I verified the client’s identity and that this is the correct number.</span>
              </label>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={closePhoneCorrection} disabled={phoneCorrectionSaving}>
                Cancel
              </Button>
              <Button
                className="btn-primary"
                onClick={savePhoneCorrection}
                disabled={phoneCorrectionSaving || !phoneIdentityConfirmed || !phoneCorrectionValue.trim()}
                data-testid="phone-correction-save"
              >
                {phoneCorrectionSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                Save correction
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Edit user dialog */}
      {editUser && (
        <Dialog open={!!editUser} onOpenChange={v => !v && setEditUser(null)}>
          <DialogContent data-testid="user-edit-dialog">
            <DialogHeader><DialogTitle>Edit user — {editUser.email}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Name</Label><Input value={editForm.name || ''} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} data-testid="user-edit-name" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Role</Label>
                  <Select value={editForm.role} onValueChange={v => setEditForm(f => ({ ...f, role: v }))}>
                    <SelectTrigger data-testid="user-edit-role"><SelectValue /></SelectTrigger>
                    <SelectContent>{ALL_ROLES.map(r => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Status</Label>
                  <Select value={editForm.status || 'active'} onValueChange={v => setEditForm(f => ({ ...f, status: v }))}>
                    <SelectTrigger data-testid="user-edit-status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="suspended">Suspended</SelectItem>
                      <SelectItem value="pending">Pending</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input type="checkbox" id="mod-cb" checked={!!editForm.isModerator} onChange={e => setEditForm(f => ({ ...f, isModerator: e.target.checked }))} className="h-4 w-4" />
                <label htmlFor="mod-cb" className="text-sm">Forum moderator</label>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditUser(null)}>Cancel</Button>
              <Button className="btn-primary" onClick={saveEdit} disabled={editSaving} data-testid="user-edit-save-btn">
                {editSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}Save changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Import dialog */}
      <Dialog open={importOpen} onOpenChange={v => !v && closeImport()}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="users-import-dialog">
          <DialogHeader>
            <DialogTitle>Import users</DialogTitle>
            <DialogDescription>
              Upload a CSV or JSON file, or paste content directly. Use dry-run to preview before committing.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Format + file */}
            <div className="flex items-center gap-3">
              <Select value={importFormat} onValueChange={setImportFormat}>
                <SelectTrigger className="w-28" data-testid="import-format-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="csv">CSV</SelectItem>
                  <SelectItem value="json">JSON</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} data-testid="import-file-btn">
                <Upload className="h-3.5 w-3.5 mr-1.5" />Choose file
              </Button>
              <input ref={fileRef} type="file" accept=".csv,.json" className="hidden" onChange={onFileChange} />
            </div>

            {/* Template hint */}
            <div className="rounded-lg border bg-muted/30 p-3 text-xs">
              <div className="font-semibold mb-1.5">CSV template</div>
              <pre className="font-mono whitespace-pre-wrap text-muted-foreground">{CSV_TEMPLATE}</pre>
              <Button variant="ghost" size="sm" className="mt-1.5 h-6 text-xs" onClick={() => setImportContent(CSV_TEMPLATE)}
                data-testid="import-use-template-btn">Use template</Button>
            </div>

            <div>
              <Label>Content</Label>
              <Textarea
                rows={8}
                className="font-mono text-xs mt-1"
                placeholder={importFormat === 'csv'
                  ? 'name,email,role,password\n…'
                  : '[{"name":"…","email":"…","role":"client","password":"…"}]'}
                value={importContent}
                onChange={e => setImportContent(e.target.value)}
                data-testid="import-content-textarea"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="dry-run-cb"
                checked={importDryRun}
                onChange={e => setImportDryRun(e.target.checked)}
                className="h-4 w-4"
                data-testid="import-dryrun-checkbox"
              />
              <label htmlFor="dry-run-cb" className="text-sm">Dry run (preview only — no data saved)</label>
            </div>

            {/* Results */}
            {importResult && (
              <div className="rounded-lg border p-3 space-y-2 text-sm" data-testid="import-results">
                <div className="flex gap-4 text-xs font-semibold">
                  <span className="text-green-600">{importResult.dryRun ? importResult.wouldImport : importResult.imported} {importResult.dryRun ? 'would import' : 'imported'}</span>
                  <span className="text-amber-600">{importResult.skipped} skipped</span>
                  <span className="text-red-600">{importResult.errors} errors</span>
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1">
                  {(importResult.preview || importResult.results || []).map((r, i) => (
                    <div key={`${r.email || 'row'}-${i}`} className={`flex items-start gap-2 text-xs px-2 py-1 rounded ${
                      r.status === 'error' ? 'bg-red-50 dark:bg-red-950/30' :
                      r.status === 'skipped' ? 'bg-amber-50 dark:bg-amber-950/30' :
                      'bg-green-50 dark:bg-green-950/30'
                    }`} data-testid={`import-row-${i}`}>
                      {r.status === 'error' ? <AlertTriangle className="h-3 w-3 text-red-500 mt-0.5 shrink-0" /> :
                       r.status === 'skipped' ? <X className="h-3 w-3 text-amber-500 mt-0.5 shrink-0" /> :
                       <Check className="h-3 w-3 text-green-600 mt-0.5 shrink-0" />}
                      <div>
                        <span className="font-mono">{r.email}</span>
                        {r.status === 'error' && <span className="text-red-600 ml-2">{r.errors?.join('; ')}</span>}
                        {r.status === 'skipped' && <span className="text-amber-600 ml-2">{r.reason}</span>}
                        {r.status === 'would-import' && <span className="text-green-600 ml-2">ready to import</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeImport} data-testid="import-cancel-btn">Cancel</Button>
            <Button
              className="btn-primary"
              onClick={runImport}
              disabled={importLoading || !importContent.trim()}
              data-testid="import-run-btn"
            >
              {importLoading
                ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />Processing…</>
                : importDryRun ? 'Preview import' : `Import users`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
