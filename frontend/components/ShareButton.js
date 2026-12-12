'use client';

import { useState } from 'react';
import { Share2, Link2, Twitter, Facebook, Mail, Check, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from 'sonner';

export default function ShareButton({ url, title = '', text = '' }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const shareUrl = (typeof window !== 'undefined' && url?.startsWith?.('/')) ? `${window.location.origin}${url}` : url;

  const tryNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, text, url: shareUrl });
        setOpen(false);
        return true;
      } catch {
        // user cancelled or unsupported – fall through to popover
      }
    }
    return false;
  };

  const handleClick = async (e) => {
    e.preventDefault();
    const shared = await tryNativeShare();
    if (!shared) setOpen((o) => !o);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success('Link copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy link');
    }
  };

  const enc = encodeURIComponent;
  const links = [
    { label: 'X / Twitter', icon: Twitter, href: `https://twitter.com/intent/tweet?text=${enc(`${title} – ${text}`)}&url=${enc(shareUrl)}` },
    { label: 'Facebook', icon: Facebook, href: `https://www.facebook.com/sharer/sharer.php?u=${enc(shareUrl)}` },
    { label: 'WhatsApp', icon: MessageCircle, href: `https://wa.me/?text=${enc(`${title} ${shareUrl}`)}` },
    { label: 'Email', icon: Mail, href: `mailto:?subject=${enc(title || 'Check this out')}&body=${enc((text ? text + '\n\n' : '') + shareUrl)}` }
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" onClick={handleClick} data-testid="share-btn">
          <Share2 className="h-4 w-4 mr-2" />Share
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2" data-testid="share-popover">
        <div className="space-y-1">
          <button
            onClick={copy}
            className="w-full flex items-center justify-between px-2 py-2 text-sm rounded-lg hover:bg-muted transition-colors"
            data-testid="share-copy-link"
          >
            <span className="flex items-center gap-2">
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Link2 className="h-4 w-4" />}
              {copied ? 'Copied!' : 'Copy link'}
            </span>
            <span className="text-[10px] text-muted-foreground truncate max-w-[110px]">{shareUrl?.replace(/^https?:\/\//, '')}</span>
          </button>
          <div className="h-px bg-border my-1" />
          {links.map((l) => (
            <a
              key={l.label}
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center gap-2 px-2 py-2 text-sm rounded-lg hover:bg-muted transition-colors"
              data-testid={`share-${l.label.toLowerCase().split(' ')[0]}`}
            >
              <l.icon className="h-4 w-4" />
              <span>{l.label} (opens in a new tab)</span>
            </a>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
