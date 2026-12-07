'use client';

import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ThumbsUp, MessageSquare, Pin, ChevronLeft, Send, Flag } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

const CAT_COLORS = {
  general: 'bg-blue-100 text-blue-700',
  tips: 'bg-green-100 text-green-700',
  pricing: 'bg-yellow-100 text-yellow-700',
  showcase: 'bg-purple-100 text-purple-700',
  help: 'bg-amber-100 text-amber-700'
};

export default function ForumPostPage() {
  const { id } = useParams();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const pendingComment=useRef(null),commentBusy=useRef(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    try { const u = JSON.parse(localStorage.getItem('pl_user') || 'null'); setUser(u); } catch {}
    loadPost();
  }, [id]);

  const loadPost = async () => {
    setLoading(true);
    const r = await fetch('/api/forum/posts/' + id);
    if (r.ok) setPost(await r.json());
    else { toast.error('Post not found'); router.push('/forum'); }
    setLoading(false);
  };

  const likePost = async () => {
    if (!user) { toast.error('Sign in to like'); return; }
    await fetch('/api/forum/posts/' + id + '/like', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id }) });
    loadPost();
  };

  const submitComment = async () => {
    if (!user) { toast.error('Sign in to comment'); router.push('/login'); return; }
    if (!comment.trim()||commentBusy.current) return;
    const text=comment.trim();
    if(!pendingComment.current||pendingComment.current.postId!==id||pendingComment.current.text!==text)pendingComment.current={postId:id,text,key:crypto.randomUUID()};
    commentBusy.current=true;setSubmitting(true);
    try{
      const res=await fetch('/api/forum/posts/'+id+'/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({authorId:user.id,text,requestId:pendingComment.current.key})});
      if(res.ok){pendingComment.current=null;setComment('');loadPost();toast.success('Comment added');}
      else toast.error('Failed to comment; retry will reuse the request');
    }catch{toast.error('Connection interrupted; retry will reuse the request');}
    finally{commentBusy.current=false;setSubmitting(false);}
  };

  const submitReport = async () => {
    if (!user) { toast.error('Sign in to report'); router.push('/login'); return; }
    setReporting(true);
    try {
      const res = await fetch('/api/forum/posts/' + id + '/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, reason: reportReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Failed to report'); return; }
      toast.success(data.alreadyReported ? 'Already reported' : 'Thanks — moderators have been notified');
      setReportOpen(false); setReportReason('');
    } finally {
      setReporting(false);
    }
  };

  if (loading) return <div className="min-h-screen"><Header /><div className="p-10 text-center">Loading…</div></div>;
  if (!post) return null;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-8 max-w-3xl">
        <Button variant="ghost" size="sm" onClick={() => router.push('/forum')} className="mb-4">
          <ChevronLeft className="h-4 w-4 mr-1" />Back to forum
        </Button>

        {/* Post */}
        <Card className="p-5 card-soft mb-5">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {post.isPinned && <Badge variant="secondary"><Pin className="h-3 w-3 mr-1" />Pinned</Badge>}
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full capitalize ${CAT_COLORS[post.industry] || 'bg-muted text-muted-foreground'}`}>
              {post.industry}
            </span>
          </div>
          <h1 className="text-2xl font-bold mb-3">{post.title}</h1>
          <div className="flex items-center gap-3 text-sm text-muted-foreground mb-4">
            <span className="font-medium text-foreground">{post.authorName}</span>
            <span className="capitalize bg-muted px-1.5 py-0.5 rounded text-xs">{post.authorRole}</span>
            <span>{new Date(post.createdAt).toLocaleDateString()}</span>
          </div>
          <div className="text-sm leading-relaxed whitespace-pre-line">{post.body}</div>
          <div className="flex items-center gap-4 mt-5 pt-4 border-t">
            <button onClick={likePost} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors">
              <ThumbsUp className="h-4 w-4" />{post.likeCount || 0} likes
            </button>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <MessageSquare className="h-4 w-4" />{(post.comments || []).length} comments
            </div>
            <button
              onClick={() => { if (!user) { toast.error('Sign in to report'); router.push('/login'); return; } setReportOpen(true); }}
              className="flex items-center gap-2 text-sm text-muted-foreground hover:text-red-500 transition-colors ml-auto"
              data-testid="forum-report-btn"
            >
              <Flag className="h-4 w-4" /> Report
            </button>
          </div>
        </Card>

        {/* Comments */}
        <h3 className="font-semibold mb-3">Comments ({(post.comments || []).length})</h3>
        <div className="space-y-3 mb-5">
          {(post.comments || []).length === 0 && (
            <Card className="p-4 text-sm text-muted-foreground text-center">No comments yet. Be the first to reply!</Card>
          )}
          {(post.comments || []).map(c => (
            <Card key={c.id} className="p-4 card-soft">
              <div className="flex items-center gap-2 mb-2">
                <div className="h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold bg-secondary text-secondary-foreground">
                  {c.authorName?.[0]?.toUpperCase() || '?'}
                </div>
                <span className="font-semibold text-sm">{c.authorName}</span>
                <span className="text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleDateString()}</span>
              </div>
              <p className="text-sm">{c.text}</p>
            </Card>
          ))}
        </div>

        {/* Add comment */}
        <Card className="p-4 card-soft">
          <Label className="font-semibold">Add a comment</Label>
          {!user && (
            <p className="text-sm text-muted-foreground mt-2">You must <button onClick={() => router.push('/login')} className="text-primary underline">sign in</button> to comment.</p>
          )}
          {user && (
            <>
              <Textarea rows={3} value={comment} onChange={e => setComment(e.target.value)} placeholder="Share your thoughts or advice..." className="mt-2" />
              <Button onClick={submitComment} disabled={submitting || !comment.trim()} className="mt-2 btn-primary">
                <Send className="h-4 w-4 mr-2" />{submitting ? 'Posting…' : 'Post comment'}
              </Button>
            </>
          )}
        </Card>
      </div>

      {/* Report dialog */}
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report this post</DialogTitle>
            <DialogDescription>
              Let moderators know why this post breaks the rules. Reports are anonymous to the post's author.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={4}
            value={reportReason}
            onChange={e => setReportReason(e.target.value)}
            placeholder="Spam, harassment, off-topic, …"
            data-testid="forum-report-reason"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setReportOpen(false); setReportReason(''); }}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={submitReport}
              disabled={reporting}
              data-testid="forum-report-confirm"
            >
              <Flag className="h-4 w-4 mr-2" /> {reporting ? 'Reporting…' : 'Submit report'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
