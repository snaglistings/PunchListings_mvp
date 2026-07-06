'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// All template functionality lives in the Pro Dashboard → Templates tab.
export default function TemplatesRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/pro/dashboard?tab=templates'); }, [router]);
  return null;
}
