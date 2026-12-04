import './globals.css';
import { headers } from 'next/headers';
import { Toaster } from '@/components/ui/sonner';
import PolicyGate from '@/components/PolicyGate';
import ThemeProvider from '@/components/ThemeProvider';
import ServiceWorkerRegistrar from '@/components/ServiceWorkerRegistrar';
import { Outfit, IBM_Plex_Sans } from 'next/font/google';

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700', '900'],
  variable: '--font-outfit',
  display: 'swap',
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-ibm-plex',
  display: 'swap',
});

export const metadata = {
  title: 'Punchlistings — Hire trusted local pros nationwide',
  description: 'Find verified, top-rated home service pros across the United States.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Punchlistings',
  },
};

export const viewport = {
  themeColor: '#1d4ed8',
  width: 'device-width',
  initialScale: 1,
};

// Inline shim that lets us drop `'unsafe-inline'` from CSP `style-src-elem`.
//
// MUST execute synchronously, in document order, BEFORE any framework chunk
// (Sonner / Radix popper / MapLibre register their `<style>` blocks at module-
// eval time via `document.createElement('style') + head.appendChild(...)`).
//
// We render this as a RAW <script dangerouslySetInnerHTML> in <head> rather
// than via Next.js's <Script strategy="beforeInteractive">. The Next.js
// wrapper queues the code into `self.__next_s` which is only flushed after
// the framework bundle initialises — by then Sonner's stylesheet is already
// in the DOM unnonced.
//
// ── XSS POSTURE — read before changing ────────────────────────────────────
// 1. STYLE_NONCE_SHIM and the theme-init script below are HARD-CODED string
//    LITERALS authored in this repo. They never embed user-controlled data
//    or runtime values — sanitising them with DOMPurify (HTML sanitiser)
//    would mangle the JavaScript source and break the app.
// 2. The browser only executes them because each <script> carries a per-
//    request CSP nonce. Without the nonce the strict `script-src 'self'
//    'nonce-...' 'strict-dynamic'` directive blocks them.
// 3. An XSS payload that injected a `<style>` via innerHTML / outerHTML
//    does NOT go through Node.appendChild, so our shim does NOT auto-nonce
//    it — those are still blocked by `style-src-elem`. The shim only
//    auto-nonces styles inserted by legitimate first-party / dependency JS.
// 4. If you ever need to interpolate dynamic data into these scripts, the
//    correct fix is to JSON.stringify(value) the data — NOT to introduce
//    DOMPurify (DOMPurify is for HTML, not JS).
const STYLE_NONCE_SHIM = `(function(){var d=document,m=d.querySelector('meta[name=csp-nonce]'),n=m&&m.content;if(!n)return;var p=Node.prototype,a=p.appendChild,i=p.insertBefore;function s(c){try{if(c&&c.nodeType===1&&c.tagName==='STYLE'&&!c.getAttribute('nonce'))c.setAttribute('nonce',n);}catch(e){}return c;}p.appendChild=function(c){return a.call(this,s(c));};p.insertBefore=function(c,r){return i.call(this,s(c),r);};})();`;

export default async function RootLayout({ children }) {
  const nonce = (await headers()).get('x-nonce') || undefined;

  return (
    <html lang="en" suppressHydrationWarning className={`${outfit.variable} ${ibmPlexSans.variable}`}>
      <head>
        {/* MUST be first so the shim below can read it synchronously. */}
        {nonce && <meta name="csp-nonce" content={nonce} suppressHydrationWarning />}
        {/* Raw inline script (not the next/script wrapper) so it runs in document order,
            before any deferred/async framework chunk evaluates. */}
        {nonce && (
          // eslint-disable-next-line react/no-danger
          <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: STYLE_NONCE_SHIM }} />
        )}
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="Punchlistings" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="format-detection" content="telephone=no" />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        {/* Theme/mode init — prevents FOUC. Raw script in body so it runs before paint. */}
        {/* eslint-disable-next-line react/no-danger */}
        <script suppressHydrationWarning nonce={nonce} dangerouslySetInnerHTML={{ __html: `try{var V=['blue-collar','blue-lagoon','green-envy','orange-new-black'];var t=localStorage.getItem('pl_theme');t=V.indexOf(t)>=0?t:'blue-collar';var m=localStorage.getItem('pl_mode');m=m==='dark'?'dark':(!m&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');var h=document.documentElement;h.setAttribute('data-theme',t);if(m==='dark')h.classList.add('dark');}catch(e){}` }} />

        <ThemeProvider>
          <PolicyGate>{children}</PolicyGate>
          <Toaster richColors position="top-right" />
        </ThemeProvider>
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
