'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ExternalLink, Search, Star } from 'lucide-react';

const errorCopy = {
  PLACES_DISABLED: 'Google Places preview is not enabled for this environment.',
  PLACES_EMERGENCY_DISABLED: 'Google Places requests are temporarily paused.',
  PLACES_QUOTA_EXHAUSTED: 'The daily Google Places request or spending limit has been reached. Try again tomorrow.',
  PLACES_USAGE_UNQUALIFIED: 'Google Places usage controls are unavailable. No request was sent.',
  PLACES_UNAVAILABLE: 'Google Places could not complete the request. Please try again later.',
  PLACES_INVALID_ID: 'Enter a valid Google Place ID.',
};

export default function GoogleReviewsImporter({ proId }) {
  const [placeId, setPlaceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const preview = async () => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const response = await fetch(`/api/pros/${encodeURIComponent(proId)}/google-reviews-import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ placeId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(errorCopy[data.code] || 'Google review preview failed. Please try again later.');
        return;
      }
      setResult(data);
    } catch {
      setError('Google review preview failed. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="google-place-id">Google Place ID</Label>
        <Input
          id="google-place-id"
          value={placeId}
          onChange={(event) => setPlaceId(event.target.value)}
          placeholder="ChIJN1t_tDeuEmsRUsoyG83frY4"
          maxLength={512}
          autoComplete="off"
          data-testid="google-place-id"
        />
        <p className="mt-1 text-[11px] text-muted-foreground">
          Preview public Google Maps reviews. The preview is not saved and does not affect your PunchListings rating.
        </p>
      </div>
      <Button onClick={preview} disabled={busy || !placeId.trim()} className="btn-primary" data-testid="google-preview-btn">
        <Search className="mr-1 h-4 w-4" />
        {busy ? 'Loading preview…' : 'Preview Google reviews'}
      </Button>
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
          {error}
        </div>
      )}
      {result && (
        <section aria-label="Google review preview" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold">{result.place?.name || 'Google Maps reviews'}</div>
            {result.mocked && <Badge variant="outline">SYNTHETIC TEST DATA</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">
            Google selects up to five reviews for this preview. They remain separate from PunchListings reviews and are not stored.
          </p>
          {result.reviews?.length ? result.reviews.map((review, index) => (
            <article key={`${review.author}-${index}`} className="rounded-xl border p-3">
              <div className="flex items-start gap-3">
                {review.authorPhotoUrl ? (
                  <img
                    src={review.authorPhotoUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  <div aria-hidden="true" className="h-9 w-9 rounded-full bg-muted" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {review.authorProfileUrl ? (
                      <a className="font-medium underline" href={review.authorProfileUrl} target="_blank" rel="noopener noreferrer">
                        {review.author}
                      </a>
                    ) : <span className="font-medium">{review.author}</span>}
                    <span className="inline-flex items-center gap-1 text-sm" aria-label={`${review.rating} out of 5 stars`}>
                      <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-500" /> {review.rating}/5
                    </span>
                    {review.relativePublishTime && <span className="text-xs text-muted-foreground">{review.relativePublishTime}</span>}
                  </div>
                  {review.text && <p className="mt-2 whitespace-pre-wrap text-sm">{review.text}</p>}
                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    {review.googleMapsUri && (
                      <a className="inline-flex items-center gap-1 underline" href={review.googleMapsUri} target="_blank" rel="noopener noreferrer">
                        See this review on Google Maps <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {review.flagContentUri && (
                      <a className="underline" href={review.flagContentUri} target="_blank" rel="noopener noreferrer">
                        Report this review
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </article>
          )) : <p className="rounded-lg bg-muted/40 p-3 text-sm">Google returned no reviews for this place.</p>}
          {result.place?.googleMapsUri && (
            <a className="inline-flex items-center gap-1 text-xs font-medium underline" href={result.place.googleMapsUri} target="_blank" rel="noopener noreferrer">
              Reviews and place information from Google Maps <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </section>
      )}
    </div>
  );
}
