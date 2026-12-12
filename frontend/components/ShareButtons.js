'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Facebook, Twitter, MessageSquare, Link as LinkIcon, Share2, Check } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Reusable share menu — Facebook, X/Twitter, Pinterest, SMS, Copy link, Native share.
 *
 * Props:
 *   url       full URL to share (required)
 *   text      optional caption / tweet body
 *   imageUrl  optional image URL (for Pinterest "pin" intent)
 *   testidPrefix prefix for data-testid (default 'share')
 */
export default function ShareButtons({ url, text = '', imageUrl = '', testidPrefix = 'share' }) {
  const [copied, setCopied] = useState(false);

  const enc = encodeURIComponent;
  const fbUrl = `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}&quote=${enc(text)}`;
  const xUrl  = `https://twitter.com/intent/tweet?url=${enc(url)}&text=${enc(text)}`;
  const pinUrl = `https://pinterest.com/pin/create/button/?url=${enc(url)}&description=${enc(text)}${imageUrl ? `&media=${enc(imageUrl)}` : ''}`;
  // SMS: use sms: link (mobile); desktop will copy
  const smsBody = `${text}${text ? ' — ' : ''}${url}`;
  const smsHref = `sms:?body=${enc(smsBody)}`;

  const openWindow = (href) => {
    if (typeof window !== 'undefined') {
      window.open(href, '_blank', 'noopener,noreferrer,width=600,height=600');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast.success('Link copied');
    } catch (_) {
      toast.error('Copy failed');
    }
  };

  const nativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: text || 'Punchlistings', text, url });
      } catch (_) { /* cancelled */ }
    } else {
      copyLink();
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" data-testid={`${testidPrefix}-trigger`}>
          <Share2 className="h-3.5 w-3.5 mr-1.5" /> Share
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="end">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => openWindow(fbUrl)}
            className="flex items-center gap-2 px-3 py-2 rounded hover:bg-muted text-sm"
            data-testid={`${testidPrefix}-facebook`}
          >
            <Facebook className="h-4 w-4 text-[#1877F2]" /> Facebook (opens in a new tab)
          </button>
          <button
            onClick={() => openWindow(xUrl)}
            className="flex items-center gap-2 px-3 py-2 rounded hover:bg-muted text-sm"
            data-testid={`${testidPrefix}-twitter`}
          >
            <Twitter className="h-4 w-4 text-foreground" /> X / Twitter (opens in a new tab)
          </button>
          <button
            onClick={() => openWindow(pinUrl)}
            className="flex items-center gap-2 px-3 py-2 rounded hover:bg-muted text-sm"
            data-testid={`${testidPrefix}-pinterest`}
          >
            <span className="h-4 w-4 rounded-full bg-[#E60023] text-white text-[10px] font-black flex items-center justify-center">P</span>
            Pinterest (opens in a new tab)
          </button>
          <a
            href={smsHref}
            className="flex items-center gap-2 px-3 py-2 rounded hover:bg-muted text-sm"
            data-testid={`${testidPrefix}-sms`}
          >
            <MessageSquare className="h-4 w-4 text-emerald-600" /> SMS
          </a>
          <button
            onClick={copyLink}
            className="flex items-center gap-2 px-3 py-2 rounded hover:bg-muted text-sm col-span-2 justify-center border-t mt-1 pt-2"
            data-testid={`${testidPrefix}-copy`}
          >
            {copied ? <Check className="h-4 w-4 text-green-600" /> : <LinkIcon className="h-4 w-4" />} {copied ? 'Copied!' : 'Copy link'}
          </button>
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              onClick={nativeShare}
              className="flex items-center gap-2 px-3 py-2 rounded hover:bg-muted text-sm col-span-2 justify-center"
              data-testid={`${testidPrefix}-native`}
            >
              <Share2 className="h-4 w-4" /> More…
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
