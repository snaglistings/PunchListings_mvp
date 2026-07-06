'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, ChevronLeft, ChevronRight, MapPin, DollarSign, Calendar, Star, ExternalLink, ShieldCheck } from 'lucide-react';
import ShareButtons from '@/components/ShareButtons';

export default function PublicProjectPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = params?.id;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [imgIdx, setImgIdx] = useState(0);
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/pro/projects/${projectId}/public`)
      .then(r => r.ok ? r.json() : r.json().then(j => { throw new Error(j.error || 'Not found'); }))
      .then(d => setData(d))
      .catch(e => setErr(e.message))
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) return <div className="min-h-screen"><Header /><div className="p-10 text-center text-sm text-muted-foreground">Loading project…</div></div>;
  if (err || !data?.project) return <div className="min-h-screen"><Header /><div className="p-10 text-center"><p className="font-medium">Project not available</p><p className="text-sm text-muted-foreground">{err || 'Not found'}</p></div></div>;

  const { project, pro } = data;
  const images = project.images || [];
  const cur = images[imgIdx] || null;
  const next = () => setImgIdx(i => (i + 1) % Math.max(1, images.length));
  const prev = () => setImgIdx(i => (i - 1 + images.length) % Math.max(1, images.length));

  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
  const shareText = `${project.title}${pro?.businessName ? ` by ${pro.businessName}` : ''}`;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-4xl" data-testid="public-project-page">
        <Button variant="ghost" size="sm" onClick={() => router.back()} className="mb-4">
          <ArrowLeft className="h-4 w-4 mr-1" /> Back
        </Button>

        {/* Hero image / carousel */}
        {cur && (
          <Card className="overflow-hidden mb-4" data-testid="project-hero">
            <div className="relative bg-muted">
              <img src={cur.url} alt={cur.title || project.title} className="w-full max-h-[460px] object-cover" />
              {images.length > 1 && (
                <>
                  <button onClick={prev} aria-label="Previous photo" data-testid="project-prev-btn"
                    className="absolute left-2 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/40 text-white grid place-items-center hover:bg-black/60">
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button onClick={next} aria-label="Next photo" data-testid="project-next-btn"
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/40 text-white grid place-items-center hover:bg-black/60">
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-black/50 text-white text-xs">{imgIdx + 1} / {images.length}</div>
                </>
              )}
              <div className="absolute top-2 left-2 flex gap-1">
                {cur.before && <Badge className="bg-amber-500 hover:bg-amber-500">Before</Badge>}
                {cur.after && <Badge className="bg-green-500 hover:bg-green-500">After</Badge>}
              </div>
            </div>
            {images.length > 1 && (
              <div className="flex gap-1 p-2 overflow-x-auto" data-testid="project-thumbs">
                {images.map((img, i) => (
                  <button key={i} onClick={() => setImgIdx(i)} className={`shrink-0 h-14 w-20 rounded overflow-hidden border-2 transition-all ${i === imgIdx ? 'border-primary' : 'border-transparent opacity-60 hover:opacity-100'}`}>
                    <img src={img.url} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* Header section */}
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold" data-testid="project-title">{project.title}</h1>
            <div className="flex flex-wrap gap-3 mt-1.5 text-sm text-muted-foreground">
              {(project.address?.city || project.address?.state) && (
                <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />
                  {[project.address.city, project.address.state, project.address.zip].filter(Boolean).join(', ')}
                </span>
              )}
              {project.date && <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />{new Date(project.date).toLocaleDateString()}</span>}
              {project.budget && <span className="inline-flex items-center gap-1"><DollarSign className="h-3.5 w-3.5" />Budget: {project.budget}</span>}
              {project.actualPrice && <span className="inline-flex items-center gap-1 text-green-700"><DollarSign className="h-3.5 w-3.5" />Actual: {project.actualPrice}</span>}
            </div>
          </div>
          <ShareButtons url={shareUrl} text={shareText} testidPrefix="project-share" />
        </div>

        {/* Description */}
        {project.description && (
          <Card className="p-5 card-soft mb-4">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase mb-2">About this project</h3>
            <p className="whitespace-pre-line text-sm leading-relaxed">{project.description}</p>
          </Card>
        )}

        {/* Pro card */}
        {pro && (
          <Card className="p-4 card-soft flex items-center gap-3" data-testid="project-pro-card">
            {pro.avatarUrl && <img src={pro.avatarUrl} alt={pro.businessName} className="h-12 w-12 rounded-full object-cover" />}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <div className="font-semibold truncate">{pro.businessName || pro.ownerName || 'Pro'}</div>
                <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
              </div>
              {typeof pro.rating === 'number' && (
                <div className="text-xs text-muted-foreground flex items-center gap-1"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{pro.rating.toFixed(1)}</div>
              )}
            </div>
            <Button size="sm" variant="outline" onClick={() => router.push(`/pros/${pro.slug || pro.id}`)} data-testid="view-pro-btn">
              View pro <ExternalLink className="h-3.5 w-3.5 ml-1" />
            </Button>
          </Card>
        )}

        <p className="text-[11px] text-muted-foreground mt-4 text-center">
          Address shown approximately (city/state/zip only) to protect homeowner privacy.
        </p>
      </div>
    </div>
  );
}
