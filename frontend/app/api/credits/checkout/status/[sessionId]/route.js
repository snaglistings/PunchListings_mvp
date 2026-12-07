/** Native FastAPI owns payment status and settlement authorization. */
export const dynamic='force-dynamic';
const reply=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req,{params}){
 const {sessionId}=await params;
 // Only one opaque checkout identifier; never accept URL syntax or path traversal.
 if(typeof sessionId!=='string'||! /^[A-Za-z0-9_-]{1,255}$/.test(sessionId))return reply({error:'Invalid checkout identifier'},400);
 const headers=new Headers();
 for(const name of ['authorization','cookie']){
  const value=req.headers.get(name);if(value)headers.set(name,value);
 }
 try{
  // Both the supervised launcher and disposable acceptance use port 8001.
  // Never send account credentials to a configurable public origin or follow redirects.
  const upstream=await fetch('http://127.0.0.1:8001/api/credits/checkout/status/'+sessionId,{
   method:'GET',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)
  });
  if(upstream.status<200||upstream.status>=600||upstream.status>=300&&upstream.status<400)return reply({error:'Payment status unavailable'},503);
  const data=await upstream.json();
  return reply(data,upstream.status);
 }catch{return reply({error:'Payment status unavailable'},503);}
}
