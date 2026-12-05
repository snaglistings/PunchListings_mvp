import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MessageSquare } from 'lucide-react';

export default function ChatTab({ chatRooms }) {
  const router = useRouter();

  return (
    <Card className="p-4 card-soft">
      <h3 className="font-semibold mb-3">Messages</h3>
      {chatRooms.length === 0 && (
        <div className="py-8 text-center">
          <MessageSquare className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="text-sm text-muted-foreground">No conversations yet. Clients will message you when they see your profile.</p>
        </div>
      )}
      <div className="space-y-2">
        {chatRooms.map(room => (
          <button
            key={room.id}
            onClick={() => router.push('/chat?room=' + room.id)}
            className="w-full text-left p-3 rounded-xl border hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div
                  className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 bg-secondary text-secondary-foreground"
                >
                  {(room.otherUser?.name || '?')[0].toUpperCase()}
                </div>
                <div>
                  <div className="font-medium text-sm">{room.otherProfile?.businessName || room.otherUser?.name || 'Unknown'}</div>
                  <div className="text-xs text-muted-foreground line-clamp-1">{room.lastMessage || 'No messages yet'}</div>
                </div>
              </div>
              {room.unreadCount > 0 && (
                <Badge className="shrink-0 bg-primary">{room.unreadCount}</Badge>
              )}
            </div>
          </button>
        ))}
      </div>
      <Button className="mt-4 w-full" variant="outline" onClick={() => router.push('/chat')}>
        <MessageSquare className="h-4 w-4 mr-2" />Open full messages
      </Button>
    </Card>
  );
}
