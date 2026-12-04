'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Bell, BellOff, MessageSquare, Star, Calendar, Coins, TrendingUp, Check, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { pushSupported, pushPermission, pushOptedIn, requestPushPermission, disablePush, showBrowserNotification } from '@/lib/push';

const TYPE_ICONS = {
  message: MessageSquare,
  review: Star,
  appointment: Calendar,
  invoice: Coins,
  lead_new: TrendingUp,
  credit: Coins
};

const TYPE_COLORS = {
  message: 'text-blue-500',
  review: 'text-yellow-500',
  appointment: 'text-purple-500',
  invoice: 'text-green-500',
  lead_new: 'text-primary',
  credit: 'text-orange-500'
};

export default function NotificationsPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [notifs, setNotifs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState('');
  const [pushState, setPushState] = useState({ supported: false, permission: 'default', optedIn: false });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    (async () => {
      try {
        const r = await fetch('/api/auth/me',{signal:controller.signal,cache:'no-store'});
        if (!active) return;
        if (r.status === 401 || r.status === 403) {setError('Sign in to view notifications.');setLoading(false);return;}
        if (!r.ok) throw Error('Session check failed');
        const data = await r.json();
        if (!active) return;
        if(!data.user?.id)throw Error('Invalid session response');
        setUser(data.user);
        await loadNotifs(controller.signal);
      } catch(e) { if(active && e.name !== 'AbortError'){setError('Could not load notifications. Refresh to retry.');setLoading(false);} }
    })();
    setPushState({ supported: pushSupported(), permission: pushPermission(), optedIn: pushOptedIn() });
    return () => {active=false;controller.abort();};
  }, []);

  const enablePush = async () => {
    const perm = await requestPushPermission();
    setPushState({ supported: pushSupported(), permission: perm, optedIn: pushOptedIn() });
    if (perm === 'granted') {
      toast.success('Browser notifications enabled');
      showBrowserNotification('Notifications enabled', {
        body: "We'll alert you here when you get new messages, leads, or reviews.",
        tag: 'pl-push-welcome',
      });
    } else if (perm === 'denied') {
      toast.error('Permission denied. Enable from your browser site settings.');
    } else {
      toast('Permission request dismissed');
    }
  };

  const turnOffPush = () => {
    disablePush();
    setPushState({ ...pushState, optedIn: false });
    toast('Browser notifications turned off');
  };

  const loadNotifs = async (signal) => {
    setLoading(true);
    try {
      const r = await fetch('/api/notifications',{signal,cache:'no-store'});
      if (r.status === 401 || r.status === 403) {setNotifs([]);setUser(null);setError('Session expired. Sign in again.');return;}
      if (!r.ok) throw Error('Notifications unavailable');
      const data = await r.json();
      if (!signal?.aborted) setNotifs(Array.isArray(data)?data:[]);
    } finally {if(!signal?.aborted)setLoading(false);}
  };

  const markRead = async (id) => {
    try {
      const r = await fetch('/api/notifications/' + id + '/read', { method: 'PATCH' });
      if (!r.ok) throw Error('Update failed');
      setNotifs(old=>old.map(n => n.id === id ? {...n,read:true}:n));
    } catch {toast.error('Could not mark notification as read');}
  };

  const markAllRead = async () => {
    try {
      const r = await fetch('/api/notifications/mark-all-read', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if (!r.ok) throw Error('Update failed');
      setNotifs(old=>old.map(n=>({...n,read:true})));
      toast.success('All marked as read');
    } catch {toast.error('Could not mark notifications as read');}
  };

  const handleClick = (notif) => {
    markRead(notif.id);
    if (typeof notif.link==='string' && /^\/(?![\/\\])/.test(notif.link)) router.push(notif.link);
  };

  const unreadCount = notifs.filter(n => !n.read).length;

  if (!user) return <div className="min-h-screen"><Header/><main className="container mx-auto p-8"><h1 className="text-2xl font-bold">Notifications</h1><p role="status">{loading?'Checking session…':error||'Sign in to view notifications.'}</p><div className="flex gap-2 mt-3"><Button onClick={()=>router.push('/login')}>Sign in</Button><Button variant="outline" onClick={()=>window.location.reload()}>Retry</Button></div></main></div>;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-8 max-w-2xl">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Bell className="h-6 w-6 text-primary" />
              Notifications
            </h1>
            {unreadCount > 0 && <p className="text-sm text-muted-foreground">{unreadCount} unread</p>}
          </div>
          {user && (
            <Button variant="outline" size="sm" disabled={loading||unreadCount===0} onClick={markAllRead}>
              <CheckCheck className="h-4 w-4 mr-2" />Mark all read
            </Button>
          )}
        </div>

        {error && <p role="alert">{error} <Button variant="outline" onClick={()=>window.location.reload()}>Retry</Button></p>}
        {loading && <div className="py-8 text-center text-sm text-muted-foreground">Loading…</div>}

        {/* Browser push notifications opt-in card */}
        <Card className="p-4 mb-4 card-soft" data-testid="push-optin-card">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 bg-secondary">
              {pushState.optedIn ? <Bell className="h-4 w-4 text-primary" /> : <BellOff className="h-4 w-4 text-muted-foreground" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm">Browser notifications</div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {!pushState.supported && 'Your browser does not support web notifications.'}
                {pushState.supported && pushState.permission === 'denied' && 'You blocked notifications. Re-enable from your browser site settings, then refresh.'}
                {pushState.supported && pushState.permission !== 'denied' && pushState.optedIn && 'Enabled — get desktop alerts for new messages, leads, reviews & appointments.'}
                {pushState.supported && pushState.permission !== 'denied' && !pushState.optedIn && 'Enable desktop alerts so you never miss a new message, lead, or review.'}
              </p>
            </div>
            {pushState.supported && pushState.permission !== 'denied' && (
              pushState.optedIn ? (
                <Button variant="outline" size="sm" onClick={turnOffPush} data-testid="push-disable-btn">Turn off</Button>
              ) : (
                <Button size="sm" className="btn-primary" onClick={enablePush} data-testid="push-enable-btn">
                  <Bell className="h-4 w-4 mr-1.5" />Enable
                </Button>
              )
            )}
          </div>
        </Card>

        {!loading && !error && notifs.length === 0 && (
          <Card className="p-8 text-center">
            <Bell className="h-8 w-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm text-muted-foreground">No notifications yet.</p>
          </Card>
        )}

        <div className="space-y-2">
          {notifs.map(notif => {
            const Icon = TYPE_ICONS[notif.type] || Bell;
            const iconColor = TYPE_COLORS[notif.type] || 'text-muted-foreground';
            return (
              <Card key={notif.id}
                className={`p-4 cursor-pointer transition-all hover:shadow-md ${
                  !notif.read ? 'border-primary/30 bg-primary/5' : 'opacity-75'
                }`}
                onClick={() => handleClick(notif)}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 ${iconColor}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-sm">{notif.title}</div>
                      {!notif.read && <div className="h-2 w-2 rounded-full shrink-0 bg-primary" />}
                    </div>
                    <p className="text-sm text-muted-foreground">{notif.body}</p>
                    <p className="text-xs text-muted-foreground mt-1">{new Date(notif.createdAt).toLocaleString()}</p>
                  </div>
                  {notif.read && <Check className="h-4 w-4 text-muted-foreground shrink-0" />}
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
