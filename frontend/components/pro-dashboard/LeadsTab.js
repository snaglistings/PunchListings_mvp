'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Eye, FileText, Phone, Mail, Lock, Sparkles, Flame, Zap, Camera, X, ImagePlus, MapPin, ExternalLink } from 'lucide-react';
import LeadMapSnippet from '@/components/LeadMapSnippet';
import { ZIPS } from '@/lib/zips';
import { toast } from 'sonner';

function PhotoStrip({ photos = [], revealed }) {
  const [lightbox, setLightbox] = useState(null);
  if (!photos.length) return null;
  return (
    <>
      <div className="flex gap-1.5 mt-2 flex-wrap" data-testid="lead-photos">
        {photos.map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            onClick={() => revealed && setLightbox(src)}
            className={`relative h-16 w-16 rounded-lg overflow-hidden border border-border shrink-0 transition-all
              ${revealed ? 'cursor-zoom-in hover:scale-105' : 'cursor-default'}`}
            data-testid={`lead-photo-${i}`}
            title={revealed ? 'Click to enlarge' : 'Reveal contact to view photos'}
          >
            <img
              src={src}
              alt={`Job photo ${i + 1}`}
              className={`h-full w-full object-cover transition-all ${revealed ? '' : 'blur-md scale-110 brightness-75'}`}
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
            {!revealed && i === 0 && (
              <span className="absolute inset-0 flex items-center justify-center">
                <Camera className="h-4 w-4 text-white drop-shadow" />
              </span>
            )}
          </button>
        ))}
        {!revealed && (
          <span className="text-[10px] text-muted-foreground self-center ml-1">
            {photos.length} photo{photos.length > 1 ? 's' : ''} — reveal to view
          </span>
        )}
      </div>

      <Dialog open={!!lightbox} onOpenChange={() => setLightbox(null)}>
        <DialogContent className="max-w-2xl p-2 bg-black border-0" data-testid="photo-lightbox">
          <button onClick={() => setLightbox(null)} className="absolute top-2 right-2 z-10 text-white/80 hover:text-white">
            <X className="h-5 w-5" />
          </button>
          {lightbox && <img src={lightbox} alt="Lead photo" className="w-full rounded-lg" />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function LeadsTab({ leads, profile, onReveal, onMakeEstimate }) {
  if (leads.length === 0) {
    return (
      <Card className="p-12 text-center">
        <Sparkles className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
        <p className="font-medium">No leads yet</p>
        <p className="text-sm text-muted-foreground mt-1">New client leads will appear here. Make sure your services and ZIP are set in your profile.</p>
      </Card>
    );
  }

  const requestPhotos = async (leadId) => {
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('pl_token') : null;
      const r = await fetch(`/api/leads/${leadId}/request-photos`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if(r.ok)toast.success('Photo request sent to client');else toast.error('Purchase the lead before requesting photos');
    } catch { toast.error('Failed to send'); }
  };

  return (
    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
      {leads.map(l => {
        const revealed      = (l.revealedBy || []).includes(profile.id);
        const ageHrs        = (Date.now() - new Date(l.createdAt).getTime()) / 3600000;
        const isHot         = ageHrs < 2;
        const isWarm        = ageHrs < 12;
        const isAutoMatched = l.autoMatched && l.assignedProId === profile.id;
        const hasPhotos     = Array.isArray(l.photos) && l.photos.length > 0;
        const city          = ZIPS[l.zip]?.city || '';
        const fullAddr      = [l.address, city, 'GA', l.zip].filter(Boolean).join(', ');
        const mapsUrl       = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddr)}`;

        return (
          <Card
            key={l.id}
            className={`p-4 card-soft transition-all ${isHot ? 'ring-1 ring-orange-400' : ''} ${isAutoMatched ? 'ring-2' : ''}`}
            style={isAutoMatched ? { boxShadow: '0 0 0 2px hsl(var(--primary))' } : {}}
            data-testid={`lead-card-${l.id}`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Badge variant={l.status === 'new' ? 'default' : 'secondary'}>{l.status}</Badge>
                {isAutoMatched && (
                  <Badge className="bg-gradient-to-r from-purple-500 to-pink-500 text-white text-[10px]" data-testid="automatched-badge">
                    <Zap className="h-2.5 w-2.5 mr-0.5" />Auto-matched
                  </Badge>
                )}
                {isHot && <Badge className="bg-orange-500 text-white text-[10px]"><Flame className="h-2.5 w-2.5 mr-0.5" />Hot</Badge>}
                {!isHot && isWarm && <Badge variant="outline" className="text-[10px] text-orange-600 border-orange-300">Warm</Badge>}
                {hasPhotos && (
                  <Badge variant="outline" className="text-[10px] gap-0.5 text-blue-600 border-blue-300">
                    <Camera className="h-2.5 w-2.5" />{l.photos.length} photo{l.photos.length > 1 ? 's' : ''}
                  </Badge>
                )}
              </div>
              <span className="text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleDateString()}</span>
            </div>

            <div className="font-semibold">{l.service?.name || l.serviceSlug || 'Service'}</div>
            <div className="text-xs text-muted-foreground">ZIP {l.zip} &middot; Budget {l.budget || '—'} &middot; {Math.round(ageHrs)}h ago</div>

            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              {l.isExclusive && <Badge className="text-[10px] bg-yellow-500 text-black">Exclusive</Badge>}
              {l.verifiedEmail && <Badge variant="outline" className="text-[10px] text-green-700 border-green-300">Verified email</Badge>}
              {l.verifiedPhone && <Badge variant="outline" className="text-[10px] text-green-700 border-green-300">Verified phone</Badge>}
              {l.intentScore >= 80 && <Badge variant="outline" className="text-[10px] text-blue-700 border-blue-300">High intent</Badge>}
            </div>

            <p className="text-sm mt-2 line-clamp-2 text-muted-foreground">{l.details || 'Purchase this lead to view request details.'}</p>

            <PhotoStrip photos={l.photos} revealed={revealed} />

            {!revealed && (
              <div className="mt-2">
                <LeadMapSnippet lat={l.lat} lng={l.lng} size={120} label={`Approximate · ZIP ${l.zip}`} />
              </div>
            )}

            <div className="mt-3 space-y-1">
              {revealed ? (
                <>
                  <div className="font-medium text-sm">{l.name}</div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Phone className="h-3 w-3" />{l.phone}</div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Mail className="h-3 w-3" />{l.email}</div>
                  {(l.address || l.zip) && (
                    <div className="flex items-start gap-2 text-xs text-muted-foreground">
                      <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                      <span>{fullAddr}</span>
                      <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                        className="text-primary hover:underline shrink-0 flex items-center gap-0.5"
                        data-testid={`maps-link-${l.id}`}>
                        <ExternalLink className="h-2.5 w-2.5" />Map (opens in a new tab)
                      </a>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-muted-foreground flex items-center gap-1 bg-muted/40 rounded-lg p-2">
                  <Lock className="h-3 w-3" />Contact hidden &middot; Costs {l.creditCost ?? 5} credits to reveal
                </div>
              )}
            </div>

            <div className="flex gap-2 mt-3">
              {!revealed ? (
                <Button size="sm" onClick={() => onReveal(l)} className="btn-primary flex-1" data-testid={`reveal-btn-${l.id}`}>
                  <Eye className="h-4 w-4 mr-1" />Reveal ({profile.credits < (l.creditCost ?? 5) ? <span className="text-red-300">Need credits</span> : `${l.creditCost ?? 5} cr.`})
                </Button>
              ) : (
                <>
                  <Button size="sm" onClick={() => onMakeEstimate(l)} className="btn-primary flex-1" data-testid={`estimate-btn-${l.id}`}>
                    <FileText className="h-4 w-4 mr-1" />Make estimate
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => requestPhotos(l.id)}
                    title="Ask client for more photos"
                    data-testid={`request-photos-btn-${l.id}`}
                  >
                    <ImagePlus className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
