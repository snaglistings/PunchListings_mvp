import { ImageResponse } from 'next/og';
import { getDb } from '@/lib/mongodb';
import { homeProScore } from '@/lib/api-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PALETTE = {
  bg0: '#040833',
  bg1: '#0d25c7',
  bg2: '#5cb4e8',
  card: '#ffffff',
  ink: '#0a0f2a',
  muted: '#5b6478',
  primary: '#0d25c7',
  accent: '#fbbf24',
};

export async function GET(_req, { params }) {
  const { id } = params;
  let pro = null;
  try {
    const db = await getDb();
    pro = await db.collection('pro_profiles').findOne(
      { id },
      { projection: { _id: 0, password: 0 } }
    );
  } catch (_) {}

  const businessName = pro?.businessName || 'Punchlistings Pro';
  const ownerName = pro?.ownerName || '';
  const rating = typeof pro?.rating === 'number' ? pro.rating.toFixed(1) : '—';
  const reviewsCount = pro?.reviewsCount || 0;
  const services = (pro?.services || []).slice(0, 4).map((s) => s.replace(/-/g, ' '));
  const zip = pro?.zip || '';
  const score = pro ? homeProScore(pro) : 0;
  const responseHours = pro?.responseHours;
  const hireCount = pro?.hireCount || 0;
  const verified = !!pro?.verifiedPhone;

  const scoreColor = score >= 80 ? '#16a34a' : score >= 60 ? PALETTE.primary : '#d97706';
  const ratingLine = `★ ${rating}`;
  const reviewsLine = `${reviewsCount} reviews`;
  const zipLine = zip ? `· ZIP ${zip}` : '';
  const responseLine = typeof responseHours !== 'undefined' ? `Responds in ~${responseHours}h` : '';
  const hireLine = `${hireCount} jobs completed`;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          background: `linear-gradient(135deg, ${PALETTE.bg0} 0%, ${PALETTE.bg1} 60%, ${PALETTE.bg2} 100%)`,
          padding: '56px 64px',
          fontFamily: 'sans-serif',
          color: '#fff',
        }}
      >
        {/* Brand row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: '#fff',
              color: PALETTE.primary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 900,
              fontSize: 22,
            }}
          >
            P
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>
            <div style={{ display: 'flex', fontSize: 30, fontWeight: 900, letterSpacing: -0.5 }}>
              Punchlistings
            </div>
            <div style={{ display: 'flex', fontSize: 16, opacity: 0.7, letterSpacing: 2, textTransform: 'uppercase' }}>
              Verified Local Pros
            </div>
          </div>
        </div>

        {/* Main card */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            marginTop: 36,
            background: PALETTE.card,
            borderRadius: 28,
            padding: '40px 44px',
            color: PALETTE.ink,
            flex: 1,
            boxShadow: '0 24px 60px rgba(0,0,0,0.25)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
            <div
              style={{
                width: 132,
                height: 132,
                borderRadius: 999,
                background: `linear-gradient(135deg, ${PALETTE.bg1}, ${PALETTE.bg2})`,
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 56,
                fontWeight: 900,
                flexShrink: 0,
              }}
            >
              {(businessName[0] || 'P').toUpperCase()}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  fontSize: 56,
                  fontWeight: 900,
                  letterSpacing: -1.2,
                  lineHeight: 1.05,
                  marginBottom: 10,
                }}
              >
                {businessName}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontSize: 26, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', color: PALETTE.accent, fontWeight: 800 }}>
                  {ratingLine}
                </div>
                <div style={{ display: 'flex', color: PALETTE.muted }}>
                  {reviewsLine}
                </div>
                {zipLine ? (
                  <div style={{ display: 'flex', color: PALETTE.muted }}>{zipLine}</div>
                ) : null}
                {verified ? (
                  <div
                    style={{
                      display: 'flex',
                      background: '#dcfce7',
                      color: '#166534',
                      borderRadius: 8,
                      padding: '4px 10px',
                      fontSize: 18,
                      fontWeight: 700,
                    }}
                  >
                    ✓ Verified
                  </div>
                ) : null}
              </div>
              {ownerName ? (
                <div style={{ display: 'flex', color: PALETTE.muted, fontSize: 22, marginTop: 4 }}>
                  {ownerName}
                </div>
              ) : null}
            </div>
          </div>

          {/* Services chips */}
          {services.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 28 }}>
              {services.map((s) => (
                <div
                  key={s}
                  style={{
                    display: 'flex',
                    background: '#eef2ff',
                    color: PALETTE.primary,
                    padding: '8px 16px',
                    borderRadius: 999,
                    fontSize: 22,
                    fontWeight: 600,
                    textTransform: 'capitalize',
                  }}
                >
                  {s}
                </div>
              ))}
            </div>
          ) : null}

          {/* Score + stats row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 32, marginTop: 'auto' }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                background: '#f8fafc',
                borderRadius: 18,
                padding: '18px 22px',
                minWidth: 240,
              }}
            >
              <div style={{ display: 'flex', fontSize: 16, color: PALETTE.muted, textTransform: 'uppercase', letterSpacing: 2, fontWeight: 700 }}>
                Home Pro Score™
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 6 }}>
                <div style={{ display: 'flex', fontSize: 56, fontWeight: 900, color: scoreColor, lineHeight: 1 }}>
                  {String(score)}
                </div>
                <div style={{ display: 'flex', fontSize: 22, color: PALETTE.muted }}>/100</div>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 22, color: PALETTE.ink }}>
              {responseLine ? (
                <div style={{ display: 'flex', color: PALETTE.ink }}>{responseLine}</div>
              ) : null}
              <div style={{ display: 'flex', color: PALETTE.ink }}>{hireLine}</div>
            </div>
            <div style={{ display: 'flex', flex: 1 }} />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: PALETTE.primary,
                color: '#fff',
                padding: '14px 24px',
                borderRadius: 14,
                fontSize: 22,
                fontWeight: 800,
              }}
            >
              Get a free quote →
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=600, s-maxage=600, stale-while-revalidate=86400',
      },
    }
  );
}
