import { Badge } from '@/components/ui/badge';
import { ShieldCheck, ShieldAlert, TrendingUp, Users } from 'lucide-react';

/**
 * GuaranteeBadges — small set of pills surfacing a lead's guarantee + scoring data.
 * Designed to drop into any lead card. Renders nothing when no data is provided.
 *
 * Props (all optional — falls back gracefully):
 *   leadType:        'guaranteed' | 'standard' | 'low_confidence'
 *   intentScore:     0-100
 *   verifiedEmail:   boolean
 *   verifiedPhone:   boolean
 *   maxBuyers:       number (cap)
 *   unlockCount:     number (current)
 *   compact:         boolean — smaller layout for dense card grids
 */
export default function GuaranteeBadges({
  leadType,
  intentScore,
  verifiedEmail,
  verifiedPhone,
  maxBuyers,
  unlockCount,
  compact = false,
}) {
  const slotsLeft = (maxBuyers != null && unlockCount != null)
    ? Math.max(0, maxBuyers - unlockCount)
    : null;

  const intent = typeof intentScore === 'number' ? intentScore : null;
  const intentTone = intent == null ? null
    : intent >= 80 ? 'high'
    : intent >= 55 ? 'mid'
    : 'low';

  const tone = compact ? 'text-[10px]' : 'text-xs';

  return (
    <div className={`flex items-center gap-1.5 flex-wrap`} data-testid="guarantee-badges">
      {leadType === 'guaranteed' && (
        <Badge
          className={`bg-emerald-600 hover:bg-emerald-600 text-white ${tone}`}
          data-testid="badge-guaranteed"
        >
          <ShieldCheck className="h-3 w-3 mr-0.5" />Guaranteed
        </Badge>
      )}
      {leadType === 'low_confidence' && (
        <Badge
          variant="outline"
          className={`border-amber-400 text-amber-700 dark:text-amber-300 ${tone}`}
          data-testid="badge-low-confidence"
        >
          <ShieldAlert className="h-3 w-3 mr-0.5" />Low confidence
        </Badge>
      )}
      {intent != null && (
        <Badge
          variant="outline"
          className={`${tone} ${
            intentTone === 'high'  ? 'text-blue-700 border-blue-300 dark:text-blue-300 dark:border-blue-700'
            : intentTone === 'mid' ? 'text-slate-700 border-slate-300 dark:text-slate-300'
            : 'text-muted-foreground'
          }`}
          data-testid="badge-intent-score"
          title="Intent score (0-100)"
        >
          <TrendingUp className="h-3 w-3 mr-0.5" />Intent {intent}
        </Badge>
      )}
      {verifiedEmail && (
        <Badge variant="outline" className={`text-green-700 border-green-300 ${tone}`} data-testid="badge-verified-email">
          Email verified
        </Badge>
      )}
      {verifiedPhone && (
        <Badge variant="outline" className={`text-green-700 border-green-300 ${tone}`} data-testid="badge-verified-phone">
          Phone verified
        </Badge>
      )}
      {slotsLeft != null && (
        <Badge
          variant="outline"
          className={`${tone} ${slotsLeft <= 1 ? 'border-orange-400 text-orange-700' : 'text-muted-foreground'}`}
          data-testid="badge-slots-left"
          title="Buyers remaining before lead is closed"
        >
          <Users className="h-3 w-3 mr-0.5" />{slotsLeft}/{maxBuyers} left
        </Badge>
      )}
    </div>
  );
}
