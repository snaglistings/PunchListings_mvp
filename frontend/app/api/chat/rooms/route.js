import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    const archivedParam = searchParams.get('archived'); // 'true' | 'false' | null
    if (!userId) return json([]);
    const D = await db();
    const rooms = await D.collection('chat_rooms').find({ participants: userId }).sort({ lastMessageAt: -1 }).toArray();
    const filtered = rooms.filter(r => {
      const isArchived = Array.isArray(r.archivedBy) && r.archivedBy.includes(userId);
      if (archivedParam === 'true') return isArchived;
      if (archivedParam === 'false') return !isArchived;
      return true;
    });
    const enriched = await Promise.all(filtered.map(async r => {
      const otherId = r.participants.find(p => p !== userId);
      const otherUser = otherId ? await D.collection('users').findOne({ id: otherId }) : null;
      let otherProfile = null;
      if (otherUser?.role === 'pro') otherProfile = await D.collection('pro_profiles').findOne({ userId: otherId });
      const unread = await D.collection('chat_messages').countDocuments({ roomId: r.id, senderId: { $ne: userId }, readBy: { $ne: userId } });
      const isArchived = Array.isArray(r.archivedBy) && r.archivedBy.includes(userId);
      return { ...stripPwd(r), otherUser: otherUser ? stripPwd(otherUser) : null, otherProfile: otherProfile ? stripPwd(otherProfile) : null, unreadCount: unread, archived: isArchived };
    }));
    return json(enriched);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { userId, otherUserId, leadId } = body;
    if (!userId || !otherUserId) return json({ error: 'userId and otherUserId required' }, 400);
    const D = await db();
    let room = await D.collection('chat_rooms').findOne({ participants: { $all: [userId, otherUserId] } });
    if (!room) {
      room = { id: uuidv4(), participants: [userId, otherUserId], leadId: leadId || null, lastMessage: '', lastMessageAt: new Date(), createdAt: new Date() };
      await D.collection('chat_rooms').insertOne(room);
    }
    return json({ ok: true, room: stripPwd(room) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
