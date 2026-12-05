import { db, json, stripPwd } from '@/lib/api-helpers';

export async function GET(req, { params }) {
  try {
    const { roomId } = await params;
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    const D = await db();
    const messages = await D.collection('chat_messages').find({ roomId }).sort({ createdAt: 1 }).toArray();
    if (userId) await D.collection('chat_messages').updateMany(
      { roomId, senderId: { $ne: userId } },
      { $addToSet: { readBy: userId } }
    );
    // Normalise legacy `attachment` (single) → `attachments` (array)
    const normalised = messages.map(({ _id, password, attachment, attachments, ...m }) => ({
      ...m,
      attachments: Array.isArray(attachments) ? attachments : attachment ? [attachment] : [],
    }));
    return json(normalised);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
