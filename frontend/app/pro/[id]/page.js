import { getDb } from '@/lib/mongodb';
import { homeProScore } from '@/lib/api-helpers';
import ProProfileClient from './ProProfileClient';

const SITE_URL = process.env.NEXT_PUBLIC_BACKEND_URL || '';

async function loadProForMeta(id) {
  try {
    const db = await getDb();
    const pro = await db.collection('pro_profiles').findOne(
      { id },
      { projection: { _id: 0, password: 0 } }
    );
    if (!pro) return null;
    pro.homeProScore = homeProScore(pro);
    return pro;
  } catch (e) {
    return null;
  }
}

export async function generateMetadata({ params }) {
  const { id } = params;
  const pro = await loadProForMeta(id);
  if (!pro) {
    return {
      title: 'Pro not found · Punchlistings',
      description: 'This pro could not be found.',
    };
  }

  const rating = typeof pro.rating === 'number' ? pro.rating.toFixed(1) : '0.0';
  const reviewsCount = pro.reviewsCount || 0;
  const score = pro.homeProScore || 0;
  const title = `${pro.businessName} · ${rating}★ on Punchlistings`;
  const services = (pro.services || []).slice(0, 3).join(', ') || 'home services';
  const description = `${pro.businessName} — ${services}. ${rating}★ from ${reviewsCount} reviews · Home Pro Score™ ${score}/100. Get a free quote on Punchlistings.`;

  const ogUrl = `${SITE_URL}/api/og/pro/${id}`;
  const canonical = `${SITE_URL}/pro/${id}`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: 'Punchlistings',
      type: 'profile',
      images: [
        {
          url: ogUrl,
          width: 1200,
          height: 630,
          alt: `${pro.businessName} on Punchlistings`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogUrl],
    },
  };
}

export default function ProProfilePage() {
  return <ProProfileClient />;
}
