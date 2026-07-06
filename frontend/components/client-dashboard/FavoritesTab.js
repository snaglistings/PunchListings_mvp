import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Heart, Star, Users } from 'lucide-react';

export default function FavoritesTab({ favorites, onRemove }) {
  const router = useRouter();

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><Users className="h-4 w-4" /> My Team ({favorites.length})</h3>
          <p className="text-xs text-muted-foreground">Your trusted lineup of saved pros — the team you call first.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => router.push('/')}>+ Add to team</Button>
      </div>
      {favorites.length === 0 && (
        <Card className="p-8 text-center">
          <Heart className="h-8 w-8 mx-auto mb-2 opacity-30" />
          <p className="text-sm text-muted-foreground mb-3">You haven&apos;t saved any pros yet.</p>
          <Button onClick={() => router.push('/')} className="btn-primary">Browse pros</Button>
        </Card>
      )}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
        {favorites.map(pro => (
          <Card key={pro.id} className="p-4 card-soft">
            <div className="flex gap-3">
              <img src={pro.avatarUrl} alt="" className="h-14 w-14 rounded-xl object-cover" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{pro.businessName}</div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />{pro.rating?.toFixed?.(1)} &middot; {pro.reviewsCount} reviews
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {(pro.badges || []).slice(0, 1).map(b => <Badge key={b} variant="secondary" className="text-[10px]">{b}</Badge>)}
                </div>
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <Button size="sm" className="flex-1 btn-primary" onClick={() => router.push('/pro/' + pro.id)}>View profile</Button>
              <Button size="sm" variant="outline" onClick={() => onRemove(pro.id)}><Heart className="h-4 w-4 fill-red-400 text-red-400" /></Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
