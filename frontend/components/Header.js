'use client';

import Link from 'next/link';
import { useEffect, useState, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Moon, Sun, Palette, Wrench, LogOut, ChevronDown, Bell, MessageSquare, Calendar, Users, BookOpen, Menu, X, Home, CreditCard, Clock, FileText, TrendingUp, User, BarChart2, FolderKanban, Filter } from 'lucide-react';
import { useTheme, PALETTES } from '@/components/ThemeProvider';
import { firePushForNewNotifications } from '@/lib/push';
import {sharedNotificationRequest} from '@/lib/notification-poll.mjs';

export default function Header({ variant = 'client' }) {
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme, mode, setMode, settings } = useTheme();
  const [user, setUser] = useState(null);
  const [unread, setUnread] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);

  const stopPolling=useRef(()=>{});
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timer;
    let failureDelay=30000;
    setUnread(0);
    setUser(null);
    const stop = () => {
      clearTimeout(timer);
      if (active) { setUnread(0); setUser(null); }
    };
    const poll = async (id) => {
      try {
        const r = await sharedNotificationRequest(id,controller.signal);
        if (!active) return;
        if (r.status === 401 || r.status === 403) { stop(); return; }
        if (r.ok) {
          failureDelay=30000;
          const notifs = r.data;
          if (!active) return;
          if (Array.isArray(notifs)) {
            setUnread(notifs.filter(n => !n.read).length);
            firePushForNewNotifications(notifs);
          }
        } else failureDelay=Math.min(300000,failureDelay*2);
      } catch (err) {
        failureDelay=Math.min(300000,failureDelay*2);
        if (active && err.name !== 'AbortError') console.warn('Failed to fetch notifications:', err.message);
      }
      if (active) timer = setTimeout(() => poll(id), failureDelay);
    };
    const initialize = async () => {
      try {
        const r = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
        if (!active) return;
        if(r.status===401||r.status===403)return;
        if(!r.ok){timer=setTimeout(initialize,60000);return;}
        const data = await r.json();
        if (!active || !data.user?.id) return;
        setUser(data.user);
        await poll(data.user.id);
      } catch (err) {
        if (active && err.name !== 'AbortError'){console.warn('Session check failed:', err.message);timer=setTimeout(initialize,60000);}
      }
    };
    const cancel=()=>{active=false;controller.abort();clearTimeout(timer);};
    stopPolling.current=cancel;
    initialize();
    return cancel;
  }, [pathname]);

  const logout = async () => {
    stopPolling.current();setUnread(0);setUser(null);
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch (err) { console.warn('Logout request failed:', err?.message); }
    localStorage.removeItem('pl_user');
    localStorage.removeItem('pl_profile');
    localStorage.removeItem('pl_token');
    localStorage.removeItem('pl_refresh_token');
    setUser(null);
    router.push('/');
    setMobileOpen(false);
  };

  const siteName = settings?.siteName || 'Punchlistings';
  const labels = settings?.headerLabels || {};

  const clientLinks = [
    { href: '/', label: labels.findPros || 'Find Pros', icon: Home },
    { href: '/client/dashboard', label: 'My Dashboard', icon: Users },
    { href: '/client/profile', label: 'My Profile', icon: User },
    { href: '/chat', label: 'Messages', icon: MessageSquare },
    { href: '/forum', label: 'Forum', icon: BookOpen }
  ];
  const proLinks = [
    { href: '/pro/dashboard', label: 'Dashboard', icon: Users },
    { href: '/chat', label: 'Messages', icon: MessageSquare },
    { href: '/forum', label: 'Forum', icon: BookOpen },
    { href: '/pro/wallet', label: 'Credits', icon: CreditCard }
  ];
  const adminLinks = [
    { href: '/admin/dashboard', label: 'Admin Dashboard', icon: Users },
    { href: '/chat', label: 'Messages', icon: MessageSquare },
    { href: '/forum', label: 'Forum', icon: BookOpen }
  ];
  const guestLinks = [
    { href: '/', label: labels.findPros || 'Find Pros' },
    { href: '/#how', label: labels.howItWorks || 'How It Works' },
    { href: '/pro', label: labels.forPros || 'For Pros' },
    { href: '/forum', label: 'Forum' }
  ];

  const navLinks = user?.role === 'pro' ? proLinks : user?.role === 'client' ? clientLinks : user?.role === 'admin' ? adminLinks : guestLinks;

  // Open a specific tab on the pro dashboard. If we're already there, switch
  // in place via a window event (the dashboard listens); otherwise navigate.
  const goProTab = (t) => {
    if (pathname === '/pro/dashboard') {
      window.dispatchEvent(new CustomEvent('pro-dashboard-tab', { detail: t }));
    } else {
      router.push('/pro/dashboard?tab=' + t);
    }
  };

  return (
    <header className="sticky top-0 z-40 glass-header" data-testid="main-header">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-4">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 font-bold text-lg shrink-0" data-testid="header-logo">
          {settings?.logoUrl ? (
            <img src={settings.logoUrl} alt="logo" className="h-7 w-7 rounded" />
          ) : (
            <div className="h-8 w-8 rounded-lg flex items-center justify-center brand-grad shadow-sm">
              <Wrench className="h-4 w-4 text-white" />
            </div>
          )}
          <span className="font-black tracking-tight font-outfit text-primary">{siteName}</span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-5 text-sm font-medium">
          {navLinks.map(l => (
            <Link key={l.href} href={l.href} className={`transition-colors hover:text-primary ${pathname === l.href ? 'text-primary font-semibold' : 'text-foreground/70'}`}>
              {l.label}
            </Link>
          ))}
          {user?.role !== 'pro' && user?.role !== 'client' && (
            <Link href="/admin/login" className="text-muted-foreground text-xs">Admin</Link>
          )}
        </nav>

        {/* Right controls */}
        <div className="flex items-center gap-1">
          {/* Post a Job CTA — visible when logged out or client */}
          {(!user || user?.role === 'client') && (
            <Button
              size="sm"
              onClick={() => router.push('/jobs/new')}
              className="hidden md:flex btn-primary h-8 px-4 text-xs font-semibold gap-1.5 mr-2"
              data-testid="header-post-job-btn"
            >
              Post a Job
            </Button>
          )}
          {/* Dark mode */}
          <Button variant="ghost" size="icon" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} aria-label="Toggle dark mode">
            {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          {/* Theme palette */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Theme palette"><Palette className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Theme palette</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {PALETTES.map((p) => (
                <DropdownMenuItem key={p.id} onClick={() => setTheme(p.id)} className="flex items-center gap-2">
                  <div className="flex gap-1">
                    {p.swatches.map((s) => (
                      <span key={s} className="inline-block h-4 w-4 rounded-sm border" style={{ background: s }} />
                    ))}
                  </div>
                  <span className={theme === p.id ? 'font-semibold' : ''}>{p.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Notifications */}
          {user && (
            <Button variant="ghost" size="icon" onClick={() => router.push('/notifications')} className="relative">
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full text-[10px] font-bold flex items-center justify-center bg-primary text-primary-foreground">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </Button>
          )}

          {/* User menu */}
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1 hidden md:flex">{user.name?.split(' ')[0] || 'Me'} <ChevronDown className="h-3 w-3" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="text-xs text-muted-foreground">{user.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {user.role === 'client' && <><DropdownMenuItem onClick={() => router.push('/client/dashboard')}>My Dashboard</DropdownMenuItem><DropdownMenuItem onClick={() => router.push('/client/profile')} data-testid="menu-client-profile"><User className="h-4 w-4 mr-2"/>My Profile</DropdownMenuItem></>}
                {user.role === 'pro' && (
                  <>
                    <DropdownMenuItem onClick={() => router.push('/pro/dashboard')}>Pro Dashboard</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => router.push('/pro/projects')} data-testid="menu-item-projects">
                      <FolderKanban className="h-4 w-4 mr-2" /> Projects
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => router.push('/pro/leads-filter')} data-testid="menu-item-leads-filter">
                      <Filter className="h-4 w-4 mr-2" /> Leads filter
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => router.push('/pro/activity')} data-testid="menu-item-activity">
                      <Clock className="h-4 w-4 mr-2" /> Activity
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => router.push('/pro/notes')} data-testid="menu-item-notes">
                      <FileText className="h-4 w-4 mr-2" /> Notes
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => router.push('/pro/score')} data-testid="menu-item-score">
                      <TrendingUp className="h-4 w-4 mr-2" /> Score detail
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => goProTab('chat')} data-testid="menu-item-messages">
                      <MessageSquare className="h-4 w-4 mr-2" /> Messages
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => goProTab('profile')} data-testid="menu-item-profile">
                      <User className="h-4 w-4 mr-2" /> Profile
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => goProTab('analytics')} data-testid="menu-item-analytics">
                      <BarChart2 className="h-4 w-4 mr-2" /> Analytics
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                {user.role === 'admin' && <DropdownMenuItem onClick={() => router.push('/admin/dashboard')}>Admin Dashboard</DropdownMenuItem>}
                <DropdownMenuItem onClick={() => router.push('/notifications')}>Notifications {unread > 0 && <Badge className="ml-auto" variant="destructive">{unread}</Badge>}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout} className="text-red-600"><LogOut className="h-4 w-4 mr-2" />Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="hidden md:flex items-center gap-2">
              <Link href={variant === 'pro' ? '/pro/login' : '/login'}><Button variant="ghost" size="sm">Sign In</Button></Link>
              <Link href={variant === 'pro' ? '/pro/signup' : '/signup'}><Button size="sm" className="btn-primary">Sign Up</Button></Link>
            </div>
          )}

          {/* Mobile menu toggle */}
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="md:hidden border-t bg-background px-4 py-4 space-y-2">
          {navLinks.map(l => (
            <Link key={l.href} href={l.href} onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2 py-2 text-sm font-medium rounded-lg px-3 ${
                pathname === l.href ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
              }`}>
              {l.icon && <l.icon className="h-4 w-4" />}
              {l.label}
            </Link>
          ))}
          {user ? (
            <button onClick={logout} className="w-full flex items-center gap-2 py-2 px-3 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950 rounded-lg">
              <LogOut className="h-4 w-4" />Sign out
            </button>
          ) : (
            <div className="flex gap-2 pt-2">
              <Link href={variant === 'pro' ? '/pro/login' : '/login'} className="flex-1" onClick={() => setMobileOpen(false)}>
                <Button variant="outline" className="w-full">Sign In</Button>
              </Link>
              <Link href={variant === 'pro' ? '/pro/signup' : '/signup'} className="flex-1" onClick={() => setMobileOpen(false)}>
                <Button className="w-full btn-primary">Sign Up</Button>
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
