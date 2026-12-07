'use client';
import { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Save, RefreshCw, Loader2, FileText, RotateCcw } from 'lucide-react';

const PAGES = [
  { slug: 'terms',      label: 'Terms of Service' },
  { slug: 'privacy',    label: 'Privacy Policy' },
  { slug: 'guidelines', label: 'Community Guidelines' },
  { slug: 'support',    label: 'Help & Support' },
];

export default function CmsTab({ adminId }) {
  const [activePage, setActivePage] = useState('terms');
  const [pages, setPages] = useState({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadPage = useCallback(async (slug) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/cms?slug=${slug}`);
      const data = await res.json();
      if(!res.ok)throw Error('Page unavailable');
      setPages(prev => ({ ...prev, [slug]: { title: data.title || '', content: data.content || '', isDefault: data.isDefault, version:data.version } }));
    } catch { toast.error('Failed to load page'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadPage(activePage); }, [activePage, loadPage]);

  const page = pages[activePage] || { title: '', content: '' };
  const setField = (k, v) => setPages(prev => ({ ...prev, [activePage]: { ...prev[activePage], [k]: v } }));

  const save = async () => {
    if (!page.title?.trim() || !page.content?.trim()) { toast.error('Title and content required'); return; }
    if(activePage!=='support'&&!confirm('Publish this policy? New registrations must accept the new version. Existing users will not be blocked.'))return;
    setSaving(true);
    try {
      const res = await fetch('/api/cms', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify({ slug: activePage, title: page.title, content: page.content, expectedVersion:page.version }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success('Page saved');
      await loadPage(activePage);
    } catch {toast.error('Publishing failed. Please retry.');} finally { setSaving(false); }
  };

  const reset = async () => {
    if (!confirm('Reset to default content?')) return;
    if(!page.version){toast.error('Reload the page before resetting');return;}
    setSaving(true);
    try{
      const res=await fetch(`/api/cms?slug=${encodeURIComponent(activePage)}&expectedVersion=${encodeURIComponent(page.version)}`,{method:'DELETE',headers:{'x-actor-id':adminId}});
      const data=await res.json();
      if(!res.ok){toast.error(data.error||'Reset failed');return;}
      await loadPage(activePage);toast.success('Reset to default');
    }catch{toast.error('Reset could not be confirmed');}finally{setSaving(false);}
  };

  return (
    <div className="grid md:grid-cols-4 gap-4" data-testid="admin-cms-tab">
      {/* Page nav */}
      <div className="space-y-1">
        {PAGES.map(p => (
          <button key={p.slug} onClick={() => setActivePage(p.slug)}
            className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors ${activePage === p.slug ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-muted/50'}`}
            data-testid={`cms-nav-${p.slug}`}>
            <FileText className="h-3.5 w-3.5 shrink-0" />{p.label}
          </button>
        ))}
        <div className="pt-2 px-3">
          <p className="text-xs text-muted-foreground">Content supports Markdown. Publishing a policy updates the version required for new registrations. Existing acceptance history is retained.</p>
        </div>
      </div>

      {/* Editor */}
      <div className="md:col-span-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{PAGES.find(p => p.slug === activePage)?.label}</span>
            {page.version&&<span className="text-xs text-muted-foreground">Version {page.version.slice(0,12)}</span>}
            {page.isDefault && <Badge variant="outline" className="text-[10px]">Default</Badge>}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => loadPage(activePage)} disabled={loading} data-testid="cms-refresh-btn">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
            {activePage==='support'&&!page.isDefault && (
              <Button variant="outline" size="sm" onClick={reset} disabled={saving||loading||!page.version} data-testid="cms-reset-btn">
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />Reset
              </Button>
            )}
            <Button size="sm" className="btn-primary" onClick={save} disabled={saving} data-testid="cms-save-btn">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}{activePage==='support'?'Save':'Publish policy'}
            </Button>
          </div>
        </div>
        {loading ? <Card className="h-64 animate-pulse bg-muted/40" /> : (
          <Card className="p-4 card-soft space-y-3">
            <div>
              <Label>Page title</Label>
              <Input value={page.title || ''} onChange={e => setField('title', e.target.value)} data-testid="cms-title-input" />
            </div>
            <div>
              <Label>Content (Markdown)</Label>
              <Textarea rows={16} className="font-mono text-xs" value={page.content || ''} onChange={e => setField('content', e.target.value)} data-testid="cms-content-textarea" />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
