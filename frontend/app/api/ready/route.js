import {getDb} from '@/lib/mongodb';
export const dynamic='force-dynamic';
export async function GET(){
 let timer;
 try{
  await Promise.race([
   (async()=>{const database=await getDb();await database.command({ping:1},{maxTimeMS:2000});})(),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('readiness timeout')),6000);})
  ]);
  return Response.json({ok:true,status:'ready',database:'available'},{headers:{'Cache-Control':'no-store'}});
 }catch{
  return Response.json({ok:false,status:'not-ready',database:'unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
 }finally{clearTimeout(timer);}
}
