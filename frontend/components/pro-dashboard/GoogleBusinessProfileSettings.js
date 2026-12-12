'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ExternalLink, MapPin, RefreshCw, Star } from 'lucide-react';

const messages = {
  GOOGLE_BUSINESS_DISABLED: 'Business Profile access is not enabled for this environment.',
  GOOGLE_BUSINESS_LOCATION_INVALID: 'That location is no longer available to the selected Google account. Reconnect and choose again.',
  GOOGLE_BUSINESS_SELECTION_EXPIRED: 'The location selection expired. Start the connection again.',
  GOOGLE_BUSINESS_REAUTH_REQUIRED: 'Reconnect the Google account to continue viewing reviews.',
  GOOGLE_BUSINESS_CURRENT_POLICIES_REQUIRED: 'Review and accept the current Punchlistings policies before connecting or viewing reviews.',
  GOOGLE_BUSINESS_NOT_CONNECTED: 'Connect a Business Profile before requesting a preview.',
  GOOGLE_BUSINESS_ALREADY_CONNECTED: 'This profile already has an active Business Profile connection.',
  GOOGLE_BUSINESS_SOURCE_LINK_UNAVAILABLE: 'Google did not provide a direct location link, so review text is not shown.',
};

export default function GoogleBusinessProfileSettings() {
  const [status, setStatus] = useState(null);
  const [locations, setLocations] = useState([]);
  const [selection, setSelection] = useState('');
  const [selectionPending, setSelectionPending] = useState(false);
  const [reviews, setReviews] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/pro/google-business/status', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'status unavailable');
      setStatus(data);
      return data;
    } catch {
      setError('Could not load Business Profile connection status.');
      return null;
    }
  }, []);

  const loadLocations = useCallback(async () => {
    setSelectionPending(true);
    try {
      const response = await fetch('/api/pro/google-business/locations', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'locations unavailable');
      setLocations(Array.isArray(data.locations) ? data.locations : []);
      if (!data.locations?.length) setError('This Google account has no locations available to manage.');
      if (data.mocked) setNotice('Synthetic test connection only. It does not authorize or represent a real Google account.');
      return true;
    } catch (caught) {
      setError(messages[caught.message] || 'The pending Google location selection is unavailable. Start again.');
      return false;
    }
  }, []);

  useEffect(() => {
    loadStatus().then(() => {
      const query = new URLSearchParams(window.location.search);
      const flow = query.get('businessProfile');
      if (flow === 'select') {
        loadLocations();
      }
      if (flow === 'empty') {
        setError('Google did not return any locations this account can manage.');
      } else if (flow === 'unavailable') {
        setError('Google Business Profile could not complete authorization. You can start again.');
      }
      if (flow) {
        query.delete('businessProfile');
        const suffix = query.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${suffix ? `?${suffix}` : ''}`);
      }
    });
  }, [loadStatus, loadLocations]);

  const selectedLocation = useMemo(
    () => locations.find((item) => `${item.accountName}|${item.locationName}` === selection),
    [locations, selection],
  );

  const connect = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/auth/google/business/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: '{}',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'start failed');
      if (data.authorizationUrl) {
        window.location.assign(data.authorizationUrl);
        return;
      }
      await loadLocations();
    } catch (caught) {
      setError(messages[caught.message] || 'Could not start Business Profile authorization.');
    } finally {
      setBusy(false);
    }
  };

  const saveLocation = async () => {
    if (!selectedLocation) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/pro/google-business/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          accountName: selectedLocation.accountName,
          locationName: selectedLocation.locationName,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'selection failed');
      setLocations([]);
      setSelection('');
      setSelectionPending(false);
      setNotice(data.mocked
        ? 'Synthetic test connection only. It does not authorize or represent a real Google account.'
        : 'Business Profile access is connected. This does not prove legal ownership of the business.');
      await loadStatus();
    } catch (caught) {
      setError(messages[caught.message] || 'Could not save this location. Reconnect and try again.');
    } finally {
      setBusy(false);
    }
  };

  const loadReviews = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    setReviews(null);
    try {
      const response = await fetch('/api/pro/google-business/reviews', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'review request failed');
      setReviews(data);
      if (data.mocked) setNotice('Synthetic test reviews only. They are not customer evidence and do not affect your Punchlistings rating.');
    } catch (caught) {
      setError(messages[caught.message] || 'Could not load the Google review preview.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect this Business Profile from Punchlistings?')) return;
    setBusy(true);
    setError('');
    setReviews(null);
    try {
      const response = await fetch('/api/pro/google-business/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: '{}',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'disconnect failed');
      setNotice(data.status === 'revocation_pending'
        ? data.message
        : 'The Business Profile is disconnected from Punchlistings.');
      await loadStatus();
    } catch {
      setError('Could not complete the disconnect request. The current connection status has not been changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 card-soft mt-4" data-testid="google-business-profile-settings">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="font-semibold">Google Business Profile management access</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            This is separate from Google sign-in. Connecting authorizes management access to one location; it does not verify legal ownership.
            Review previews stay separate from Punchlistings reviews and ratings.
          </p>
        </div>
        {status?.mocked && <Badge variant="outline">SYNTHETIC TEST DATA</Badge>}
      </div>

      {status?.connected ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <MapPin className="h-4 w-4 text-muted-foreground" />
            <span>{status.locationTitle || 'Authorized Google location'}</span>
            <Badge variant="outline">
              {status.status === 'revocation_pending' ? 'Disconnect pending' : status.status === 'reauthorization_required' ? 'Reconnect required' : 'Connected'}
            </Badge>
            {status.mapsUrl && (
              <a href={status.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
                Open location on Google Maps <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {status.status !== 'revocation_pending' && (
              <Button onClick={loadReviews} disabled={busy} variant="outline" data-testid="google-business-preview">
                <Star className="mr-1 h-4 w-4" /> Preview Business Profile reviews
              </Button>
            )}
            <Button onClick={disconnect} disabled={busy} variant="outline" data-testid="google-business-disconnect">
              {status.status === 'revocation_pending' ? 'Retry Google token revocation' : 'Disconnect'}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Review content is fetched for this preview only. Punchlistings does not store it or include it in native ratings.
          </p>
        </div>
      ) : (
        <div className="mt-4">
          <Button onClick={connect} disabled={busy || status?.providerAvailable === false} className="btn-primary" data-testid="google-business-connect">
            {busy ? 'Starting…' : 'Connect a Business Profile'}
          </Button>
          {status?.providerAvailable === false && (
            <p className="mt-2 text-xs text-muted-foreground">Business Profile authorization is not enabled for this environment.</p>
          )}
        </div>
      )}

      {locations.length > 0 && (
        <div className="mt-4 space-y-3 rounded-lg border p-3">
          <label htmlFor="google-business-location" className="text-sm font-medium">Choose the exact location you manage</label>
          <select
            id="google-business-location"
            className="w-full rounded-md border bg-background p-2 text-sm"
            value={selection}
            onChange={(event) => setSelection(event.target.value)}
            data-testid="google-business-location"
          >
            <option value="">Select a location</option>
            {locations.map((item) => {
              const value = `${item.accountName}|${item.locationName}`;
              return <option key={value} value={value}>{item.accountTitle} — {item.locationTitle}</option>;
            })}
          </select>
          <Button onClick={saveLocation} disabled={busy || !selectedLocation} data-testid="google-business-select">
            Confirm this location
          </Button>
          {locations.some((item) => item.mocked) && (
            <Badge variant="outline">SYNTHETIC TEST DATA</Badge>
          )}
        </div>
      )}
      {selectionPending && locations.length === 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">No location is selected yet.</p>
          <Button onClick={loadLocations} disabled={busy} variant="outline">Retry loading locations</Button>
        </div>
      )}

      {reviews && (
        <section className="mt-4 space-y-3" aria-label="Google Business Profile review preview">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Google Business Profile reviews</span>
            {reviews.mocked && <Badge variant="outline">SYNTHETIC TEST DATA</Badge>}
            <span className="text-xs text-muted-foreground">Newest available reviews, up to 50</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Google supplied this preview. It does not change Punchlistings reviews, search rank, or ratings.
          </p>
          {reviews.reviews?.length ? reviews.reviews.map((review) => (
            <article key={review.id} className="rounded-xl border p-3">
              <div className="flex items-start gap-3">
                {review.profilePhotoUrl && !reviews.mocked
                  ? <img src={review.profilePhotoUrl} alt="" referrerPolicy="no-referrer" className="h-9 w-9 rounded-full object-cover" />
                  : <div aria-hidden="true" className="h-9 w-9 rounded-full bg-muted" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{review.reviewerName}</span>
                    <span className="inline-flex items-center gap-1 text-sm" aria-label={`${review.rating} out of 5 stars`}>
                      <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-500" /> {review.rating}/5
                    </span>
                    {review.updateTime && <time className="text-xs text-muted-foreground">{review.updateTime}</time>}
                  </div>
                  {review.comment && <p className="mt-2 whitespace-pre-wrap text-sm">{review.comment}</p>}
                </div>
              </div>
            </article>
          )) : <p className="rounded-lg bg-muted/40 p-3 text-sm">No Business Profile reviews were returned.</p>}
          {reviews.mapsUrl && (
            <a href={reviews.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs underline">
              View this location on Google Maps <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {reviews.hasMore && (
            <p className="text-xs text-muted-foreground">This preview shows the first 50 reviews sorted by last update.</p>
          )}
          <Button onClick={() => { setReviews(null); }} variant="outline" size="sm">Close preview</Button>
        </section>
      )}

      {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {busy && <p className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><RefreshCw className="h-3 w-3 animate-spin" /> Working…</p>}
    </Card>
  );
}
