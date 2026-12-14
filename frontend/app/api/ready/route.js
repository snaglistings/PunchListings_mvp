import {getDb} from '@/lib/mongodb';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const backendOrigin=(process.env.BACKEND_URL||'http://127.0.0.1:8001').replace(/\/+$/,'');
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

async function databaseStatus(){
 let timer;
 try{
  await Promise.race([
   (async()=>{const database=await getDb();await database.command({ping:1},{maxTimeMS:2000});})(),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('database readiness timeout')),3000);})
  ]);
  return 'available';
 }catch{return 'unavailable';}
 finally{clearTimeout(timer);}
}

async function backendStatus(){
 try{
   const response=await fetch(`${backendOrigin}/openapi.json`,{
   signal:AbortSignal.timeout(2500),cache:'no-store',redirect:'error',
  });
  if(!response.ok)return 'unavailable';
  const body=await response.json();
  return typeof body?.openapi==='string'?'available':'unavailable';
 }catch{return 'unavailable';}
}

export async function GET(){
 const [database,backend]=await Promise.all([databaseStatus(),backendStatus()]);
 const ready=database==='available'&&backend==='available';
 return reply({ok:ready,status:ready?'ready':'not-ready',database,backend},ready?200:503);
}
