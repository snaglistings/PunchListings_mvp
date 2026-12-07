'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

export default function GoogleReviewsImporter({ proId, onImported }) {
  const [placeId, setPlaceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(null);
  const [association,setAssociation]=useState(null);
  const [publish,setPublish]=useState(false);
  async function loadAssociation(signal){
    try{
      const r=await fetch('/api/auth/google/business/status?profileId='+encodeURIComponent(proId),{cache:'no-store',signal});
      const data=await r.json();
      if(!signal?.aborted)setAssociation(r.ok?data:null);
    }catch{if(!signal?.aborted)setAssociation(null);}
  }
  useEffect(()=>{
    setAssociation(null);setPublish(false);
    const c=new AbortController();
    loadAssociation(c.signal);
    const timer=setInterval(()=>loadAssociation(c.signal),60000);
    return ()=>{c.abort();clearInterval(timer);};
  },[proId]);
  async function connect(){
    if(!association?.connectEnabled||busy||!placeId.trim())return;
    setBusy(true);
    try{
      const r=await fetch('/api/auth/google/business/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profileId:proId,placeId:placeId.trim(),publicDisplayApproved:publish})});
      const data=await r.json();if(!r.ok)throw Error();
      const url=new URL(data.authorizationUrl);if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth')throw Error();
      window.location.assign(url.href);
    }catch{toast.error('Business authorization unavailable');setBusy(false);}
  }
  async function disconnect(){
    if(!association?.canRevoke||busy||!window.confirm('Disconnect the local business association and remove its public link?'))return;
    setBusy(true);
    try{
      const r=await fetch('/api/pros/'+encodeURIComponent(proId)+'/google-business-link',{method:'DELETE'});
      if(!r.ok)throw Error();
      await loadAssociation();onImported?.();toast.success('Local business association disconnected.');
    }catch{toast.error('Unable to disconnect business association');}
    finally{setBusy(false);}
  }

  const doImport = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/pros/' + proId + '/google-reviews-import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ placeId })
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Import failed'); setLast(null); return; }
      setLast(data);
      if (data.imported > 0) toast.success(`Imported ${data.imported} review${data.imported === 1 ? '' : 's'}${data.mocked ? ' (demo data)' : ''}`);
      else toast(data.mocked ? 'Synthetic preview only; no reviews saved' : 'No new reviews imported');
      onImported && onImported();
    } finally { setBusy(false); }
  };

  const removeAll = async () => {
    if (!confirm('Remove all imported Google reviews?')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/pros/' + proId + '/google-reviews-import', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Remove failed'); return; }
      toast(`Removed ${data.removed} Google review${data.removed === 1 ? '' : 's'}`);
      setLast(null);
      onImported && onImported();
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Button type="button" variant="outline" disabled={!association?.connectEnabled||busy||!placeId.trim()} onClick={connect} data-testid="google-business-connect-hold">Connect Google Business Profile</Button>
        <Button type="button" variant="outline" disabled={!association?.canRevoke||busy} onClick={disconnect}>Disconnect local association</Button>
        <label className="flex gap-2 text-xs"><input type="checkbox" checked={publish} disabled={!association?.connectEnabled||busy} onChange={e=>setPublish(e.target.checked)}/>Allow public Google Maps source link after verification</label>
        <p role="status" className="text-xs">Association: {association?.state?.replaceAll('_',' ')||'unavailable'}{association?.expiresAt?(' · Expires '+new Date(association.expiresAt).toLocaleString()):''}</p>
        <p className="text-xs text-muted-foreground">Business ownership authorization is separate from account sign-in. Disconnecting removes the local link, not your Google account's provider permissions.</p>
      </div>
      <div>
        <Label>Google Place ID</Label>
        <Input
          value={placeId}
          onChange={(e) => setPlaceId(e.target.value)}
          placeholder="ChIJN1t_tDeuEmsRUsoyG83frY4"
          data-testid="google-place-id"
        />
        <p className="text-[11px] text-muted-foreground mt-1">
          Find yours at <a href="https://developers.google.com/maps/documentation/places/web-service/place-id" target="_blank" rel="noopener noreferrer" className="underline">Google&apos;s Place ID Finder</a>. A Place ID does not verify business ownership. New Google review imports are on hold pending business verification and content-use approval.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={doImport} disabled={busy || !placeId.trim()} className="btn-primary" data-testid="google-import-btn">
          <Send className="h-4 w-4 mr-1" />{busy ? 'Checking…' : 'Check Google review availability'}
        </Button>
        <Button onClick={removeAll} disabled={busy} variant="outline" data-testid="google-remove-btn">
          <Trash2 className="h-4 w-4 mr-1" />Remove imported
        </Button>
      </div>
      {last && (
        <div className="p-3 rounded-xl bg-muted/40 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Last import</span>
            {last.mocked && <Badge variant="outline" className="text-[10px] text-amber-700 border-amber-300">DEMO MODE</Badge>}
          </div>
          <div>Imported: <span className="font-semibold">{last.imported || 0}</span></div>
          <div>Total reviews: <span className="font-semibold">{last.totalReviews || 0}</span></div>
          {last.newAvgRating !== undefined && <div>New average rating: <span className="font-semibold">{last.newAvgRating?.toFixed?.(1)}</span> / 5</div>}
        </div>
      )}
    </div>
  );
}
