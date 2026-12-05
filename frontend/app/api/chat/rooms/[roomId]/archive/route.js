import { db, json, stripPwd } from '@/lib/api-helpers';

// PATCH /api/chat/rooms/:roomId/archive
// body: { userId, archived: boolean }
// Per-user archive flag — archivedBy: [userId, ...]
export async function PATCH(req, { params }) {
  try {
    const { roomId } = await params;
    const body = await req.json();
    const { userId, archived } = body;
    if (!userId) return json({ error: 'userId required' }, 400);

    const D = await db();
    const room = await D.collection('chat_rooms').findOne({ id: roomId });
    if (!room) return json({ error: 'room not found' }, 404);
    if (!Array.isArray(room.participants) || !room.participants.includes(userId)) {
      return json({ error: 'not a participant' }, 403);
    }

    const op = archived
      ? { $addToSet: { archivedBy: userId } }
      : { $pull: { archivedBy: userId } };
    await D.collection('chat_rooms').updateOne({ id: roomId }, op);

    const updated = await D.collection('chat_rooms').findOne({ id: roomId });
    return json({ ok: true, room: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
