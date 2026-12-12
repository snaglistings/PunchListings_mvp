'use client';
/**
 * CmsPage — shared component for rendering CMS-driven pages (Terms, Privacy, etc.)
 * Fetches content from /api/cms?slug=<slug> and renders Markdown as plain HTML.
 *
 * Security: even though /api/cms is admin-authored, we run the rendered HTML
 * through DOMPurify (isomorphic-dompurify works in both SSR + browser) so any
 * accidental <script>, <iframe>, on*= handlers, javascript: URLs, etc. inside
 * the markdown source get stripped. Defence in depth — admins are trusted,
 * but a compromised admin account or a misconfigured CMS migration shouldn't
 * be able to land stored-XSS in the public site.
 */
import { useState, useEffect } from 'react';
import DOMPurify from 'isomorphic-dompurify';
import Link from 'next/link';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';

/** Very lightweight Markdown → HTML (bold, italic, headings, code, hr, lists) */
function renderMarkdown(md) {
  if (!md) return '';
  return md
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/^# (.+)$/gm, '<h1 class="text-2xl font-bold mt-6 mb-3">$1</h1>')
    .replace(/^## (.+)$/gm, '<h2 class="text-xl font-semibold mt-5 mb-2">$1</h2>')
    .replace(/^### (.+)$/gm, '<h3 class="text-lg font-medium mt-4 mb-1">$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code class="bg-muted px-1 rounded text-sm">$1</code>')
    .replace(/^---$/gm, '<hr class="my-4 border-border" />')
    .replace(/^- (.+)$/gm, '<li class="ml-4 list-disc text-sm">$1</li>')
    .replace(/\n\n/g, '</p><p class="mb-3 text-sm leading-relaxed">')
    .replace(/^(.+)$(?!\n<\/(h[1-6]|li|hr))/gm, (m) => m.startsWith('<') ? m : `<p class="mb-3 text-sm leading-relaxed">${m}</p>`);
}

export default function CmsPage({ slug }) {
  const [page, setPage] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/cms?slug=${slug}`)
      .then(r => r.json())
      .then(d => { setPage(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [slug]);

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-10 max-w-3xl">
        {loading ? (
          <div className="flex items-center justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : page?.error ? (
          <Card className="p-8 text-center text-muted-foreground">Page not found.</Card>
        ) : (
          <Card className="p-8 card-soft">
            <h1 className="text-3xl font-bold mb-6">{page?.title}</h1>
            <nav aria-label="Return to signup" className="mb-6 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="inline-flex min-h-10 items-center rounded-md border border-border px-4 py-2 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Return to client signup
              </Link>
              <Link
                href="/pro/signup"
                className="inline-flex min-h-10 items-center rounded-md border border-border px-4 py-2 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Return to professional signup
              </Link>
            </nav>
            <div
              className="prose max-w-none text-foreground"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(renderMarkdown(page?.content || '')) }}
            />
          </Card>
        )}
      </div>
    </div>
  );
}
