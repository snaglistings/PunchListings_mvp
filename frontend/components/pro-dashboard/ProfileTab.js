import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Edit2, Save } from 'lucide-react';
import AutoMatchSettings from '@/components/pro-dashboard/AutoMatchSettings';
import GoogleReviewsImporter from '@/components/pro-dashboard/GoogleReviewsImporter';
import ShareButton from '@/components/ShareButton';
import { safePortfolioImages } from '@/lib/profile-media-safety.mjs';

function scoreBreakdown(profile) {
  return [
    { label: 'Rating (40 pts)', value: Math.round(((profile.rating || 0) / 5) * 40) },
    { label: 'Verification (20 pts)', value: (profile.verifiedPhone ? 15 : 0) + (profile.verifiedEmail ? 5 : 0) },
    { label: 'Completeness (20 pts)', value: Math.round(((profile.completeness || 0) / 100) * 20) },
    { label: 'Response speed (20 pts)', value: (profile.responseHours || 24) <= 2 ? 20 : (profile.responseHours || 24) <= 4 ? 15 : 10 },
  ];
}

export default function ProfileTab({ profile, services, analytics, profileEdit, setProfileEdit, profileForm, setProfileForm, onSave, onRefresh }) {
  const router = useRouter();

  return (
    <>
      <Card className="p-5 card-soft">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold">Public profile</h3>
          <div className="flex gap-2">
            {profileEdit ? (
              <>
                <Button size="sm" onClick={onSave} className="btn-primary"><Save className="h-4 w-4 mr-1" />Save</Button>
                <Button size="sm" variant="outline" onClick={() => setProfileEdit(false)}>Cancel</Button>
              </>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setProfileEdit(true)}><Edit2 className="h-4 w-4 mr-1" />Edit</Button>
            )}
          </div>
        </div>
        <div className="grid md:grid-cols-2 gap-5">
          <div className="space-y-3">
            <div>
              <Label>Bio</Label>
              <Textarea
                rows={4}
                value={profileEdit ? profileForm.bio : profile.bio || ''}
                readOnly={!profileEdit}
                onChange={e => setProfileForm({ ...profileForm, bio: e.target.value })}
                className={!profileEdit ? 'bg-muted/30' : ''}
              />
            </div>
            <div>
              <Label>Hourly rate ($)</Label>
              <Input
                type="number"
                value={profileEdit ? profileForm.hourlyRate : profile.hourlyRate || 75}
                readOnly={!profileEdit}
                onChange={e => setProfileForm({ ...profileForm, hourlyRate: parseFloat(e.target.value) || 0 })}
                className={!profileEdit ? 'bg-muted/30' : ''}
              />
            </div>
            <div>
              <Label>Avatar URL</Label>
              <Input
                value={profileEdit ? profileForm.avatarUrl : profile.avatarUrl || ''}
                readOnly={!profileEdit}
                onChange={e => setProfileForm({ ...profileForm, avatarUrl: e.target.value })}
                placeholder="/images/avatar.jpg or raster data URL"
                className={!profileEdit ? 'bg-muted/30' : ''}
              />
            </div>
            <p className="text-xs text-muted-foreground">External image links are retained but not loaded while media isolation is in effect.</p>
            <div className="p-3 bg-muted/40 rounded-xl text-sm space-y-2">
              <div className="font-semibold">Home Pro Score™ breakdown</div>
              {scoreBreakdown(profile).map(s => (
                <div key={s.label} className="flex justify-between">
                  <span className="text-muted-foreground">{s.label}</span>
                  <span className="font-bold">{s.value}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold border-t pt-1">
                <span>Total</span><span className="text-primary">{profile.homeProScore || 0} / 100</span>
              </div>
            </div>
          </div>
          <div className="space-y-3">
            <Label>Portfolio ({(profile.portfolio || []).length} images)</Label>
            <div className="grid grid-cols-3 gap-2">
              {safePortfolioImages(profile.portfolio).map((u, i) => (
                <img key={`${i}-${u}`} src={u} alt="portfolio" className="aspect-square object-cover rounded-lg" />
              ))}
              {safePortfolioImages(profile.portfolio).length === 0 && (
                <div className="col-span-3 py-8 text-center text-sm text-muted-foreground border-2 border-dashed rounded-xl">
                  No locally renderable portfolio images
                </div>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={() => router.push('/pro/' + profile.id)} className="w-full">
              View public profile
            </Button>
          </div>
        </div>
      </Card>

      <div className="mt-4">
        <AutoMatchSettings profile={profile} services={services} analytics={analytics} onSaved={onRefresh} />
      </div>

      <Card className="p-5 card-soft mt-4" data-testid="google-reviews-card">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
          <div>
            <h3 className="font-semibold flex items-center gap-2">
              <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300 font-bold text-xs">G</span>
              Google reviews
            </h3>
            <p className="text-xs text-muted-foreground">External Google review imports remain unavailable until ownership and content-use qualification is complete.</p>
          </div>
          <ShareButton url={`/pro/${profile.id}`} title={profile.businessName} text={`Check out ${profile.businessName} on Punchlistings`} />
        </div>
        <GoogleReviewsImporter proId={profile.id} onImported={onRefresh} />
      </Card>
    </>
  );
}
