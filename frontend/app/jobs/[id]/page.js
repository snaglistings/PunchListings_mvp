'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Briefcase, Clock, MapPin, DollarSign, User } from 'lucide-react';

export default function JobDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const [job, setJob]       = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/jobs/${id}`)
      .then(r => r.json())
      .then(d => { setJob(d.error ? null : d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [id]);

  if (loading) return (
    <div className="p-6 text-center text-muted-foreground text-sm">Loading…</div>
  );

  if (!job) return (
    <div className="p-6 text-center">
      <p className="text-muted-foreground text-sm">Job not found.</p>
      <Button variant="ghost" size="sm" className="mt-3" onClick={() => router.back()}>
        <ArrowLeft className="h-4 w-4 mr-1" />Go back
      </Button>
    </div>
  );

  const STATUS_VARIANT = { open: 'default', accepted: 'secondary', hired: 'secondary', completed: 'outline', cancelled: 'destructive' };

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6" data-testid="job-detail-page">
      <Button variant="ghost" size="sm" className="mb-4 -ml-2 gap-1.5" onClick={() => router.back()}
        data-testid="job-back-btn">
        <ArrowLeft className="h-4 w-4" />Back
      </Button>

      <Card className="p-6 card-soft" data-testid="job-detail-card">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h1 className="text-2xl font-black leading-tight font-outfit">
              {job.title}
            </h1>
            {job.clientName && (
              <p className="text-sm text-muted-foreground mt-0.5 flex items-center gap-1">
                <User className="h-3.5 w-3.5" />{job.clientName}
              </p>
            )}
          </div>
          <Badge variant={STATUS_VARIANT[job.status] || 'secondary'} className="capitalize shrink-0">
            {job.status}
          </Badge>
        </div>

        {job.description && (
          <p className="text-sm text-foreground/80 mb-5 leading-relaxed">{job.description}</p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          {job.skills?.length > 0 && (
            <div className="flex items-start gap-2.5">
              <Briefcase className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-muted-foreground mb-1">Skills</div>
                <div className="flex flex-wrap gap-1">
                  {job.skills.map(s => (
                    <Badge key={s} variant="secondary" className="text-xs">{s}</Badge>
                  ))}
                </div>
              </div>
            </div>
          )}
          {job.budget && (
            <div className="flex items-center gap-2.5">
              <DollarSign className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <div className="text-xs font-semibold text-muted-foreground">Budget</div>
                <div className="font-semibold">{job.budget}</div>
              </div>
            </div>
          )}
          {job.timing && (
            <div className="flex items-center gap-2.5">
              <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <div className="text-xs font-semibold text-muted-foreground">Timing</div>
                <div className="font-semibold">{job.timing}</div>
              </div>
            </div>
          )}
          {job.address && (
            <div className="flex items-center gap-2.5">
              <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <div className="text-xs font-semibold text-muted-foreground">Location</div>
                <div className="font-semibold">{job.address}</div>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
