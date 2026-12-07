// Only coalesce simultaneous requests for the same authenticated actor.
// Each caller has independent cancellation. Never cache a completed response.
export function createNotificationRequest(fetcher=globalThis.fetch){
 const active=new Map();
 const cancelled=()=>Object.assign(new Error('Request aborted'),{name:'AbortError'});
 return function request(userId,signal){
  if(typeof userId!=='string'||!userId.trim())return Promise.reject(Error('Account required'));
  if(signal?.aborted)return Promise.reject(cancelled());
  let entry=active.get(userId);
  if(!entry){
   entry={controller:new AbortController(),consumers:0,done:false};
   active.set(userId,entry);
   const finish=()=>{entry.done=true;if(active.get(userId)===entry)active.delete(userId);};
   entry.promise=Promise.resolve().then(async()=>{
    // Every consumer may cancel before the queued dispatch starts.
    if(entry.controller.signal.aborted)throw cancelled();
    const response=await fetcher('/api/notifications?userId='+encodeURIComponent(userId),{credentials:'same-origin',cache:'no-store',signal:entry.controller.signal});
    return {status:response.status,ok:response.ok,data:response.ok?await response.json():null};
   });
   entry.promise.then(finish,finish);
  }
  entry.consumers++;
  return new Promise((resolve,reject)=>{
   let ended=false;
   const finish=(fn,value)=>{
    if(ended)return;ended=true;signal?.removeEventListener('abort',abort);
    entry.consumers--;
    if(!entry.done&&entry.consumers===0){if(active.get(userId)===entry)active.delete(userId);entry.controller.abort();}
    fn(value);
   };
   const abort=()=>finish(reject,cancelled());
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted)abort();
   entry.promise.then(v=>finish(resolve,v),e=>finish(reject,e));
  });
 };
}
export const sharedNotificationRequest=createNotificationRequest((...args)=>globalThis.fetch(...args));
