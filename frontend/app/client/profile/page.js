'use client';
import Header from '@/components/Header';
import ClientProfile from '@/components/ClientProfile';
import Link from 'next/link';
export default function HomeownerProfilePage(){
 return <div className="min-h-screen"><Header variant="client"/><main className="container mx-auto max-w-3xl px-4 py-6"><Link href="/client/dashboard" className="text-sm underline">Back to dashboard</Link><div className="mt-4"><ClientProfile onSaved={data=>{try{localStorage.setItem('pl_user',JSON.stringify({...JSON.parse(localStorage.getItem('pl_user')||'{}'),...data.user}));localStorage.setItem('pl_profile',JSON.stringify({...JSON.parse(localStorage.getItem('pl_profile')||'{}'),...data.profile}));}catch{}}}/></div></main></div>;
}
