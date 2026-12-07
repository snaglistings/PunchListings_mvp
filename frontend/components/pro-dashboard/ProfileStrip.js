import { useRouter } from 'next/navigation';
import { safeProfileImage } from '@/lib/profile-media-safety.mjs';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Star, MapPin, Clock, Shield, CheckCircle2 } from 'lucide-react';

export default function ProfileStrip({ profile }) {
  const router = useRouter();
  const score = profile.homeProScore || 0;
  const scoreColor = score >= 80 ? '#16a34a' : score >= 60 ? 'hsl(var(--primary))' : '#d97706';

  return (
    <Card className="p-4 card-soft mb-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative">
          {safeProfileImage(profile.avatarUrl) ? <img src={safeProfileImage(profile.avatarUrl)} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : <span aria-hidden="true" className="block h-16 w-16 rounded-2xl bg-muted" />}
          {score >= 80 && (
            <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-green-500 flex items-center justify-center">
              <CheckCircle2 className="h-3 w-3 text-white" />
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold">{profile.businessName}</h1>
            {(profile.badges || []).map(b => <Badge key={b} variant="secondary">{b}</Badge>)}
            {profile.verifiedPhone && <Badge variant="outline" className="text-green-600 border-green-300"><Shield className="h-3 w-3 mr-1" />Verified</Badge>}
          </div>
          <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-3 mt-1">
            <span className="flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />{profile.rating?.toFixed?.(1) || '—'} &middot; {profile.reviewsCount} reviews</span>
            <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{profile.zip}</span>
            <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{profile.responseHours}h response</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Card className="p-3 px-4 bg-muted/40 border-0 text-center">
            <div className="text-xs text-muted-foreground mb-1">Home Pro Score™</div>
            <div className="text-2xl font-black" style={{ color: scoreColor }}>{score}</div>
            <Progress value={score} className="h-1.5 mt-1 w-20" />
          </Card>
          <Card className="p-3 px-4 bg-muted/40 border-0 text-center">
            <div className="text-xs text-muted-foreground mb-1">Credits</div>
            <div className="font-bold text-2xl">{profile.credits}</div>
            <Button size="sm" variant="link" className="p-0 h-auto text-xs" onClick={() => router.push('/pro/wallet')}>Buy more</Button>
          </Card>
        </div>
      </div>
    </Card>
  );
}
