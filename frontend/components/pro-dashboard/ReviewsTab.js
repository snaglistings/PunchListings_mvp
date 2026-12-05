import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Star } from 'lucide-react';

export default function ReviewsTab({ profile, reviews }) {
  return (
    <>
      <Card className="p-5 card-soft mb-4">
        <div className="flex items-center gap-6">
          <div className="text-center">
            <div className="text-5xl font-black">{profile.rating?.toFixed?.(1) || '—'}</div>
            <div className="flex gap-0.5 justify-center mt-1">
              {[1, 2, 3, 4, 5].map(i => (
                <Star
                  key={i}
                  className={`h-4 w-4 ${i <= Math.round(profile.rating || 0) ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`}
                />
              ))}
            </div>
            <div className="text-xs text-muted-foreground mt-1">{profile.reviewsCount} reviews</div>
          </div>
          <div className="flex-1">
            {[5, 4, 3, 2, 1].map(star => {
              const count = reviews.filter(r => r.rating === star).length;
              const pct = reviews.length ? (count / reviews.length) * 100 : 0;
              return (
                <div key={star} className="flex items-center gap-2 text-xs mb-1">
                  <span className="w-6">{star}★</span>
                  <Progress value={pct} className="flex-1 h-2" />
                  <span className="text-muted-foreground w-4 text-right">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      </Card>
      <div className="space-y-3">
        {reviews.length === 0 && (
          <Card className="p-12 text-center">
            <Star className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
            <p className="font-medium">No reviews yet</p>
            <p className="text-sm text-muted-foreground mt-1">Complete jobs to earn your first review.</p>
          </Card>
        )}
        {reviews.map(r => (
          <Card key={r.id} className="p-4 card-soft">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{r.author}</div>
                <div className="flex gap-0.5 mt-0.5">
                  {[1, 2, 3, 4, 5].map(i => (
                    <Star key={i} className={`h-3.5 w-3.5 ${i <= r.rating ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`} />
                  ))}
                </div>
              </div>
              <span className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</span>
            </div>
            <p className="text-sm mt-2">{r.comment}</p>
          </Card>
        ))}
      </div>
    </>
  );
}
