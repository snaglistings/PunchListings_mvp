'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Star, MapPin, Clock, Shield, Phone, Mail, Heart, MessageSquare, Calendar, Briefcase, Award, ChevronLeft } from 'lucide-react';
import { toast } from 'sonner';
import PortfolioGallery from '@/components/PortfolioGallery';
import { safeProfileImage } from '@/lib/profile-media-safety.mjs';
import { safeGoogleBusinessHref } from '@/lib/google-business-public-link.mjs';
import ShareButton from '@/components/ShareButton';
import ScheduleCalendar from '@/components/ScheduleCalendar';

export default function ProProfileClient() {
  const { id } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pro, setPro] = useState(null);
  const [businessLink, setBusinessLink] = useState(null);
  useEffect(() => {
    const profileId=pro?.id;
    setBusinessLink(null);
    if(!profileId)return;
    const controller=new AbortController();
    fetch('/api/pros/'+encodeURIComponent(profileId)+'/google-business-link',{cache:'no-store',signal:controller.signal})
      .then(r=>r.ok?r.json():null)
      .then(data=>{if(!controller.signal.aborted){const href=safeGoogleBusinessHref(data?.link);if(href)setBusinessLink({profileId,href});}})
      .catch(()=>{});
    return ()=>controller.abort();
  },[pro?.id]);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('about');
  const [isFavorited, setIsFavorited] = useState(false);
  const [reviewModal, setReviewModal] = useState(false);
  const [bookModal, setBookModal] = useState(false);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState(null);

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
      setUser(u);
    } catch (err) {
      // localStorage unavailable / corrupted JSON — guest view is fine, just log it.
      console.debug('Could not read pl_user from localStorage:', err?.message);
    }
    loadPro();
  }, [id]);

  useEffect(() => {
    const requestedTab = searchParams?.get('tab');
    if (['about', 'portfolio', 'reviews', 'schedule'].includes(requestedTab)) {
      setActiveTab(requestedTab);
    }
  }, [searchParams]);

  const loadPro = async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/pros/' + id);
      if (!r.ok) { toast.error('Pro not found'); router.push('/'); return; }
      const data = await r.json();
      setPro(data);
      // Load slots
      const sr = await fetch('/api/schedule/slots?proId=' + id);
      if (sr.ok) setSlots(await sr.json());
    } catch (e) { toast.error('Failed to load'); }
    setLoading(false);
  };

  const checkFavorite = async (u) => {
    if (!u || u.role !== 'client') return;
    const r = await fetch('/api/favorites?userId=' + u.id);
    if (r.ok) {
      const favs = await r.json();
      setIsFavorited(favs.some(f => f.id === id));
    }
  };

  useEffect(() => { if (user) checkFavorite(user); }, [user]);

  const toggleFavorite = async () => {
    if (!user) { toast.error('Sign in to save pros'); router.push('/login'); return; }
    if (isFavorited) {
      await fetch('/api/favorites/' + id + '?userId=' + user.id, { method: 'DELETE' });
      setIsFavorited(false);
      toast('Removed from favorites');
    } else {
      await fetch('/api/favorites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id, proId: id }) });
      setIsFavorited(true);
      toast.success('Saved to favorites!');
    }
  };

  const openChat = async () => {
    if (!user) { toast.error('Sign in to message pros'); router.push('/login'); return; }
    const res = await fetch('/api/chat/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id, otherUserId: pro.userId }) });
    if (res.ok) {
      const data = await res.json();
      router.push('/chat?room=' + data.room.id);
    } else toast.error('Failed to open chat');
  };

  const submitReview = async () => {
    if (!reviewForm.comment.trim()) { toast.error('Please write a comment'); return; }
    const res = await fetch('/api/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proId: id, authorId: user?.id || null, author: user?.name || 'Anonymous', rating: reviewForm.rating, comment: reviewForm.comment }) });
    if (res.ok) { toast.success('Review posted!'); setReviewModal(false); loadPro(); }
    else { const d = await res.json(); toast.error(d.error || 'Failed'); }
  };

  const bookSlot = async () => {
    if (!selectedSlot) return;
    const res = await fetch('/api/schedule/appointments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proId: id, clientId: user?.id, clientName: user?.name || 'Client', slotId: selectedSlot.id, date: selectedSlot.date, startTime: selectedSlot.startTime, endTime: selectedSlot.endTime, service: (pro?.services || []).join(', '), notes: '' }) });
    if (res.ok) { toast.success('Appointment requested!'); setBookModal(false); loadPro(); }
    else toast.error('Failed to book');
  };

  if (loading) return <div className="min-h-screen"><Header /><div className="p-10 text-center">Loading…</div></div>;
  if (!pro) return null;

  const score = pro.homeProScore || 0;
  const availableSlots = slots.filter(s => !s.isBooked);

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-5xl">
        <Button variant="ghost" size="sm" onClick={() => router.back()} className="mb-4">
          <ChevronLeft className="h-4 w-4 mr-1" />Back
        </Button>

        {/* Hero */}
        <Card className="p-5 card-soft mb-5">
          <div className="flex flex-wrap gap-5">
            {safeProfileImage(pro.avatarUrl) ? <img src={safeProfileImage(pro.avatarUrl)} alt={pro.businessName} className="h-24 w-24 rounded-2xl object-cover shrink-0" /> : <span aria-hidden="true" className="h-24 w-24 rounded-2xl bg-muted shrink-0" />}
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-bold">{pro.businessName}</h1>
                  <p className="text-muted-foreground">{pro.ownerName}</p>
                </div>
                <div className="flex gap-2">
                  <ShareButton url={`/pro/${id}`} title={pro.businessName} text={`${pro.businessName} – ${pro.rating?.toFixed?.(1) || ''}★ on Punchlistings`} />
                  <Button variant="outline" onClick={toggleFavorite} className={isFavorited ? 'text-red-500 border-red-300' : ''}>
                    <Heart className={`h-4 w-4 mr-2 ${isFavorited ? 'fill-red-500' : ''}`} />{isFavorited ? 'Saved' : 'Save'}
                  </Button>
                  <Button onClick={openChat} className="btn-primary">
                    <MessageSquare className="h-4 w-4 mr-2" />Message
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 mt-3">
                <div className="flex items-center gap-1">
                  <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                  <span className="font-semibold">{pro.rating?.toFixed?.(1)}</span>
                  <span className="text-muted-foreground text-sm">({pro.reviewsCount} reviews)</span>
                </div>
                <div className="flex items-center gap-1 text-sm text-muted-foreground">
                  <MapPin className="h-4 w-4" />{pro.zip}
                </div>
                <div className="flex items-center gap-1 text-sm text-muted-foreground">
                  <Clock className="h-4 w-4" />{pro.responseHours}h response
                </div>
                <div className="flex items-center gap-1 text-sm text-muted-foreground">
                  <Briefcase className="h-4 w-4" />{pro.hireCount} hires
                </div>
                {pro.verifiedPhone && (
                  <Badge variant="outline" className="text-green-600 border-green-300">
                    <Shield className="h-3 w-3 mr-1" />Verified
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap gap-1 mt-3">
                {(pro.badges || []).map(b => <Badge key={b} variant="secondary">{b}</Badge>)}
              </div>
            </div>
          </div>
          {/* Home Pro Score bar */}
          <div className="mt-4 p-3 bg-muted/40 rounded-xl">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-semibold">Home Pro Score™</span>
              <span className="font-black text-lg" style={{ color: score >= 80 ? '#16a34a' : score >= 60 ? 'hsl(var(--primary))' : '#d97706' }}>{score}/100</span>
            </div>
            <Progress value={score} className="h-2" />
            <p className="text-xs text-muted-foreground mt-1">Based on rating, verification, responsiveness & project history</p>
          </div>
        </Card>

        <div className="grid md:grid-cols-3 gap-5">
          <div className="md:col-span-2 space-y-5">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList>
                <TabsTrigger value="about" data-testid="tab-about">About</TabsTrigger>
                <TabsTrigger value="portfolio" data-testid="tab-portfolio">Portfolio</TabsTrigger>
                <TabsTrigger value="reviews" data-testid="tab-reviews">Reviews ({(pro.reviews || []).length})</TabsTrigger>
                <TabsTrigger value="schedule" data-testid="tab-schedule">Schedule</TabsTrigger>
              </TabsList>

              <TabsContent value="about" className="mt-3">
                <Card className="p-4 card-soft">
                  <h3 className="font-semibold mb-2">About {pro.businessName}</h3>
                  <p className="text-sm text-muted-foreground">{pro.bio}</p>
                  {pro.industry && (
                    <div className="mt-4" data-testid="public-profile-industry">
                      <div className="font-semibold text-sm mb-2">Industry</div>
                      <Badge variant="outline" className="border-primary/40 text-primary bg-primary/5">
                        {pro.industry.name}
                      </Badge>
                    </div>
                  )}
                  {Array.isArray(pro.skills) && pro.skills.length > 0 && (
                    <div className="mt-4" data-testid="public-profile-skills">
                      <div className="font-semibold text-sm mb-2">Skills</div>
                      <div className="flex flex-wrap gap-1.5">
                        {pro.skills.map(s => (
                          <Badge key={s.id} variant="secondary" className="text-xs">
                            {s.name}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="mt-4">
                    <div className="font-semibold text-sm mb-2">Services offered</div>
                    <div className="flex flex-wrap gap-2">
                      {(pro.services || []).map(s => <Badge key={s} variant="outline" className="capitalize">{s.replace(/-/g, ' ')}</Badge>)}
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      <span>Responds in ~{pro.responseHours}h</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Briefcase className="h-4 w-4 text-muted-foreground" />
                      <span>${pro.hourlyRate}/hr</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Shield className="h-4 w-4 text-muted-foreground" />
                      <span>{pro.verifiedEmail ? 'Email verified' : ''} {pro.verifiedPhone ? '| Phone verified' : ''}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Award className="h-4 w-4 text-muted-foreground" />
                      <span>{pro.hireCount} completed jobs</span>
                    </div>
                  </div>
                </Card>
              </TabsContent>

              <TabsContent value="portfolio" className="mt-3">
                <Card className="p-4 card-soft">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold">Portfolio</h3>
                    <span className="text-xs text-muted-foreground">{(pro.portfolio || []).length} images · click to expand</span>
                  </div>
                  <PortfolioGallery images={pro.portfolio || []} alt={`${pro.businessName} portfolio`} />
                </Card>
              </TabsContent>

              <TabsContent value="reviews" className="mt-3 space-y-3">
                {businessLink?.profileId===pro.id && (
                  <Card className="p-4 card-soft">
                    <p className="text-sm font-medium">External business listing</p>
                    <a href={businessLink.href} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline" data-testid="google-business-source-link">View business on Google Maps</a>
                    <p className="text-xs text-muted-foreground mt-1">External listing; separate from PunchListings reviews.</p>
                  </Card>
                )}
                {(pro.reviews || []).length === 0 && <Card className="p-6 text-center text-sm text-muted-foreground">No reviews yet. Be the first!</Card>}
                {(pro.reviews || []).map(r => (
                  <Card key={r.id} className="p-4 card-soft">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {safeProfileImage(r.googleProfilePhotoUrl) && <img src={safeProfileImage(r.googleProfilePhotoUrl)} alt="" className="h-9 w-9 rounded-full object-cover shrink-0" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                        <div className="min-w-0">
                          <div className="font-semibold flex items-center gap-2 flex-wrap">
                            {r.author}
                            {r.source === 'google' && (
                              <Badge variant="outline" className="text-[10px] gap-1 border-blue-300 text-blue-600">
                                <span className="font-bold">G</span> Google
                                {r.mocked && <span className="text-[9px] text-amber-600">(demo)</span>}
                              </Badge>
                            )}
                          </div>
                          <div className="flex gap-0.5 mt-0.5">{[1,2,3,4,5].map(i => <Star key={i} className={`h-3.5 w-3.5 ${i <= r.rating ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`} />)}</div>
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">{r.googleTimeRelative || new Date(r.createdAt).toLocaleDateString()}</span>
                    </div>
                    <p className="text-sm mt-2">{r.comment}</p>
                  </Card>
                ))}
                {user && (
                  <Button className="btn-primary" onClick={() => setReviewModal(true)}><Star className="h-4 w-4 mr-2" />Write a review</Button>
                )}
              </TabsContent>

              <TabsContent value="schedule" className="mt-3" data-testid="schedule-tab-content">
                <ScheduleCalendar
                  proId={id}
                  userId={user?.id}
                  userName={user?.name}
                  userRole={user?.role || 'guest'}
                  publicProfile
                />
              </TabsContent>
            </Tabs>
          </div>

          {/* Sidebar */}
          <div className="space-y-4">
            <Card className="p-4 card-soft">
              <h3 className="font-semibold mb-3">Book a time slot</h3>
              {availableSlots.length === 0 ? (
                <p className="text-sm text-muted-foreground">No open slots right now. Message the pro to schedule.</p>
              ) : (
                <div className="space-y-2">
                  {availableSlots.slice(0, 6).map(slot => (
                    <button key={slot.id} onClick={() => setSelectedSlot(slot === selectedSlot ? null : slot)}
                      className={`w-full text-left text-sm p-2 rounded-lg border transition-colors ${
                        selectedSlot?.id === slot.id ? 'border-primary bg-primary/10' : 'hover:bg-muted/50'
                      }`}>
                      <span className="font-medium">{slot.date}</span>
                      <span className="text-muted-foreground ml-2">{slot.startTime}–{slot.endTime}</span>
                    </button>
                  ))}
                  <Button className="w-full btn-primary" onClick={() => {
                    if (!user || user.role !== 'client') {
                      toast.error('Sign in to book');
                      router.push(`/login?redirect=${encodeURIComponent(`/pro/${id}?tab=schedule`)}`);
                      return;
                    }
                    if (!selectedSlot) { toast.error('Select a time slot'); return; }
                    setBookModal(true);
                  }} disabled={!selectedSlot}><Calendar className="h-4 w-4 mr-2" />Book slot</Button>
                </div>
              )}
            </Card>
            <Card className="p-4 card-soft">
              <Button className="w-full btn-primary mb-2" onClick={openChat}><MessageSquare className="h-4 w-4 mr-2" />Send a message</Button>
              <Button className="w-full" variant="outline" onClick={toggleFavorite}>
                <Heart className={`h-4 w-4 mr-2 ${isFavorited ? 'fill-red-500 text-red-500' : ''}`} />{isFavorited ? 'Saved' : 'Save pro'}
              </Button>
            </Card>
          </div>
        </div>
      </div>

      {/* Review modal */}
      <Dialog open={reviewModal} onOpenChange={setReviewModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review {pro.businessName}</DialogTitle>
            <DialogDescription>Share your experience to help other homeowners.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Rating</Label>
              <div className="flex gap-2 mt-1">
                {[1,2,3,4,5].map(i => (
                  <button key={i} onClick={() => setReviewForm({ ...reviewForm, rating: i })}>
                    <Star className={`h-7 w-7 ${i <= reviewForm.rating ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`} />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label>Your review</Label>
              <Textarea rows={4} value={reviewForm.comment} onChange={e => setReviewForm({ ...reviewForm, comment: e.target.value })} placeholder="Tell others about your experience..." />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={submitReview} className="btn-primary"><Star className="h-4 w-4 mr-2" />Post review</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Book modal */}
      <Dialog open={bookModal} onOpenChange={setBookModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm appointment</DialogTitle>
            <DialogDescription>{selectedSlot?.date} at {selectedSlot?.startTime}–{selectedSlot?.endTime} with {pro.businessName}</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">The pro will confirm your appointment shortly. You can discuss details in the chat.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBookModal(false)}>Cancel</Button>
            <Button onClick={bookSlot} className="btn-primary"><Calendar className="h-4 w-4 mr-2" />Confirm booking</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
