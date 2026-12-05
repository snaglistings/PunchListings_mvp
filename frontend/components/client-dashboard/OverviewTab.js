import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Heart, Star, MessageSquare, FileText, Home, BookOpen } from 'lucide-react';

export default function OverviewTab({ favorites, appointments, onSetTab, onNewRequest }) {
  const router = useRouter();
  const upcomingCount = appointments.filter(a => a.status !== 'cancelled').length;

  return (
    <div className="space-y-4">
      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-4 card-soft">
          <h3 className="font-semibold mb-3">Saved pros ({favorites.length})</h3>
          {favorites.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              <p>No saved pros yet.</p>
              <Button variant="link" className="p-0 h-auto" onClick={() => router.push('/')}>Browse pros →</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {favorites.slice(0, 3).map(pro => (
                <div key={pro.id} className="flex items-center gap-2">
                  <img src={pro.avatarUrl} alt="" className="h-8 w-8 rounded-lg object-cover" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{pro.businessName}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-1"><Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />{pro.rating?.toFixed?.(1)}</div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => router.push('/pro/' + pro.id)}>View</Button>
                </div>
              ))}
              {favorites.length > 3 && <Button variant="link" className="p-0 h-auto text-sm" onClick={() => onSetTab('favorites')}>See all {favorites.length} →</Button>}
            </div>
          )}
        </Card>

        <Card className="p-4 card-soft">
          <h3 className="font-semibold mb-3">Upcoming appointments ({upcomingCount})</h3>
          {appointments.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              <p>No appointments yet.</p>
              <Button variant="link" className="p-0 h-auto" onClick={() => router.push('/')}>Find a pro →</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {appointments.slice(0, 3).map(appt => (
                <div key={appt.id} className="text-sm p-2 border rounded-lg">
                  <div className="font-medium">{appt.service}</div>
                  <div className="text-xs text-muted-foreground">{appt.date} &middot; {appt.startTime}</div>
                  <Badge variant={appt.status === 'confirmed' ? 'default' : 'secondary'} className="mt-1">{appt.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="p-4 card-soft">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold">Quick actions</h3>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            { label: 'Find a Pro', icon: Home, action: () => router.push('/') },
            { label: 'Messages', icon: MessageSquare, action: () => router.push('/chat') },
            { label: 'Community Forum', icon: BookOpen, action: () => router.push('/forum') },
            { label: 'Request a quote', icon: FileText, action: onNewRequest },
          ].map(a => (
            <button key={a.label} onClick={a.action} className="card-soft p-3 text-center hover:scale-[1.02] transition-transform">
              <a.icon className="h-5 w-5 mx-auto mb-1 text-primary" />
              <div className="text-xs font-medium">{a.label}</div>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
