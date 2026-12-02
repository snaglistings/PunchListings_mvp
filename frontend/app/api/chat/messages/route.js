import {getUserFromRequest} from '@/lib/jwt';
import {notifyJobUser,notifyJobPosted} from '@/lib/job-email';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { broadcastToRoom } from '@/lib/chat-events';

export async function POST(req) {
  try {
    const body = await req.json();
    const { roomId, senderId, senderName, senderRole, text, replyToId, notifyVia } = body;

    // Support both `attachments` (array) and legacy `attachment` (single object)
    const attachments = Array.isArray(body.attachments)
      ? body.attachments
      : body.attachment
        ? [body.attachment]
        : [];

    if (!roomId || !senderId || (!text?.trim() && !attachments.length)) {
      return json({ error: 'roomId, senderId, and text or attachments required' }, 400);
    }
    const D = await db();

    const actor=await getUserFromRequest(req,D);
    const authorizedRoom=await D.collection('chat_rooms').findOne({id:roomId,participants:actor?.id || null});
    if(!actor||actor.id!==senderId||actor.role!==senderRole||!authorizedRoom) return json({error:'forbidden'},403);
    // ── First-message lead-unlock gate (pros only) ──────────────────────────
    // If the sender is a pro AND the chat room is tied to a specific lead AND
    // the pro has not yet revealed that lead, block the message and surface a
    // 402 with unlock metadata so the UI can render an inline Reveal CTA.
    if (senderRole === 'pro') {
      const room = await D.collection('chat_rooms').findOne({ id: roomId });
      if (room?.leadId) {
        const pro = await D.collection('pro_profiles').findOne({ userId: senderId });
        const lead = await D.collection('leads').findOne({ id: room.leadId });
        if (pro && lead) {
          const revealed = (lead.revealedBy || []).includes(pro.id);
          if (!revealed) {
            const cost = lead.creditCost ?? 5;
            return json({
              error: 'lead unlock required to send messages',
              unlockRequired: true,
              leadId: lead.id,
              proId:  pro.id,
              cost,
              proBalance: pro.credits || 0,
            }, 402);
          }
        }
      }
    }

    const msg = {
      id: uuidv4(),
      roomId,
      senderId,
      senderName:  senderName || 'User',
      senderRole:  senderRole || 'client',
      text:        text?.trim() || '',
      replyToId:   replyToId || null,
      attachments,                          // always an array
      notifyVia:   notifyVia || [],
      readBy:      [senderId],
      createdAt:   new Date(),
    };
    await D.collection('chat_messages').insertOne(msg);

    // Room preview: prefer text, else first attachment name
    const firstAtt = attachments[0];
    const preview  = msg.text || (firstAtt ? `📎 ${firstAtt.name}${attachments.length > 1 ? ` (+${attachments.length - 1})` : ''}` : '');
    await D.collection('chat_rooms').updateOne(
      { id: roomId },
      { $set: { lastMessage: preview.slice(0, 100), lastMessageAt: new Date() } }
    );

    // Notification to other participant
    const room = await D.collection('chat_rooms').findOne({ id: roomId });
    if (room) {
      const otherId = room.participants.find(p => p !== senderId);
      if (otherId) await D.collection('notifications').insertOne({
        id: uuidv4(), userId: otherId, type: 'message',
        title: 'New message',
        body:  `${senderName || 'Someone'}: ${preview.slice(0, 60)}`,
        link:  `/chat?room=${roomId}`, read: false, createdAt: new Date(),
      });
    }

    for(const recipient of authorizedRoom.participants.filter(p=>p!==actor.id)) await notifyJobUser(D,recipient,'new-message',msg.id,'/chat?room='+encodeURIComponent(roomId)).catch(()=>{});
    // Broadcast to all SSE subscribers in this room (real-time delivery)
    // Strip MongoDB _id before broadcasting
    const { _id, ...msgForBroadcast } = msg;
    broadcastToRoom(roomId, { type: 'message', message: msgForBroadcast });

    return json({ ok: true, message: msgForBroadcast });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
