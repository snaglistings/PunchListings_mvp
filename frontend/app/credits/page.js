'use client';
// /credits now lives at /pro/wallet — redirect any inbound links
import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export default function CreditsRedirect() {
  const router = useRouter();
  const sp = useSearchParams();
  useEffect(() => {
    const qs = sp.toString();
    router.replace('/pro/wallet' + (qs ? '?' + qs : ''));
  }, []); // eslint-disable-line
  return null;
}
