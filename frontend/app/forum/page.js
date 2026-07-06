'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ThumbsUp, MessageSquare, Pin, Plus, ChevronRight, Search, BookOpen } from 'lucide-react';
import { toast } from 'sonner';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'general', label: 'General' },
  { id: 'tips', label: 'Tips & Tricks' },
  { id: 'pricing', label: 'Pricing Help' },
  { id: 'showcase', label: 'Showcase' },
  { id: 'disputes', label: 'Disputes' }
];

const CAT_COLORS = {
  general: 'bg-blue-100 text-blue-700',
  tips: 'bg-green-100 text-green-700',
  pricing: 'bg-yellow-100 text-yellow-700',
  showcase: 'bg-purple-100 text-purple-700',
  disputes: 'bg-red-100 text-red-700'
};

export default function ForumPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [newPost, setNewPost] = useState(false);
  const [postForm, setPostForm] = useState({ title: '', body: '', category: 'general' });

  useEffect(() => {
    try { const u = JSON.parse(localStorage.getItem('pl_user') || 'null'); setUser(u); } catch {}
    loadPosts('all');
  }, []);

  const loadPosts = async (cat) => {
    setLoading(true);
    const r = await fetch('/api/forum/posts' + (cat !== 'all' ? '?category=' + cat : ''));
    if (r.ok) setPosts(await r.json());
    setLoading(false);
  };

  const handleCatChange = (cat) => {
    setCategory(cat);
    loadPosts(cat);
  };

  const createPost = async () => {
    if (!user) { toast.error('Sign in to post'); return; }
    if (!postForm.title.trim() || !postForm.body.trim()) { toast.error('Title and body required'); return; }
    const res = await fetch('/api/forum/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ authorId: user.id, authorName: user.name, authorRole: user.role, ...postForm }) });
    if (res.ok) { toast.success('Post created!'); setNewPost(false); setPostForm({ title: '', body: '', category: 'general' }); loadPosts(category); }
    else toast.error('Failed to post');
  };

  const likePost = async (postId) => {
    if (!user) { toast.error('Sign in to like'); return; }
    await fetch('/api/forum/posts/' + postId + '/like', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id }) });
    loadPosts(category);
  };

  const filtered = posts.filter(p => !search || p.title.toLowerCase().includes(search.toLowerCase()) || p.body.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="min-h-screen" suppressHydrationWarning>
      <Header />
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        {/* Page header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><BookOpen className="h-6 w-6 text-primary" />Community Forum</h1>
            <p className="text-sm text-muted-foreground">Tips, questions, and discussions from the pro community.</p>
          </div>
          <Button onClick={() => {
            if (!user) { toast.error('Sign in to post'); router.push('/login'); return; }
            setNewPost(true);
          }} className="btn-primary"><Plus className="h-4 w-4 mr-2" />New post</Button>
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search discussions..." className="pl-10" />
        </div>

        {/* Category tabs */}
        <div className="flex flex-wrap gap-2 mb-5">
          {CATEGORIES.map(c => (
            <button key={c.id} onClick={() => handleCatChange(c.id)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors border ${
                category === c.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted'
              }`}>
              {c.label}
            </button>
          ))}
        </div>

        {/* Posts list */}
        {loading && <div className="py-8 text-center text-sm text-muted-foreground">Loading…</div>}
        {!loading && filtered.length === 0 && (
          <Card className="p-8 text-center">
            <BookOpen className="h-8 w-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm text-muted-foreground">No posts yet in this category. Start the conversation!</p>
          </Card>
        )}
        <div className="space-y-3">
          {filtered.map(post => (
            <Card key={post.id} className="p-4 card-soft hover:shadow-md transition-shadow cursor-pointer" onClick={() => router.push('/forum/' + post.id)}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    {post.isPinned && <Badge variant="secondary" className="text-[10px]"><Pin className="h-2.5 w-2.5 mr-1" />Pinned</Badge>}
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${CAT_COLORS[post.category] || 'bg-muted text-muted-foreground'}`}>
                      {CATEGORIES.find(c => c.id === post.category)?.label || post.category}
                    </span>
                  </div>
                  <h3 className="font-semibold line-clamp-1">{post.title}</h3>
                  <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">{post.body}</p>
                  <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                    <span className="font-medium">{post.authorName}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded bg-muted capitalize`}>{post.authorRole}</span>
                    <span>{new Date(post.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <button onClick={e => { e.stopPropagation(); likePost(post.id); }}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors">
                    <ThumbsUp className="h-3.5 w-3.5" />{post.likeCount || 0}
                  </button>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <MessageSquare className="h-3.5 w-3.5" />{post.commentCount || 0}
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* New post modal */}
      <Dialog open={newPost} onOpenChange={setNewPost}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Start a discussion</DialogTitle>
            <DialogDescription>Share tips, ask questions, or showcase your work.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Category</Label>
              <Select value={postForm.category} onValueChange={v => setPostForm({ ...postForm, category: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.filter(c => c.id !== 'all').map(c => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Title</Label><Input value={postForm.title} onChange={e => setPostForm({ ...postForm, title: e.target.value })} placeholder="What's on your mind?" /></div>
            <div><Label>Body</Label><Textarea rows={5} value={postForm.body} onChange={e => setPostForm({ ...postForm, body: e.target.value })} placeholder="Share details, tips, or your question..." /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewPost(false)}>Cancel</Button>
            <Button onClick={createPost} className="btn-primary"><Plus className="h-4 w-4 mr-2" />Post</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
