// Authentication responses must never establish a session from a malformed body.
export async function readAuthResponse(response){
 const unavailable=()=>new Error('Authentication service returned an incomplete or invalid response (HTTP '+response.status+'). Please retry or contact support.');
 let data;
 try{data=await response.json();}catch{throw unavailable();}
 if(!data||typeof data!=='object'||Array.isArray(data))throw unavailable();
 if(!response.ok)throw new Error(typeof data.error==='string'&&data.error?data.error:'Authentication request failed (HTTP '+response.status+').');
 if(!data.user||typeof data.user.id!=='string'||!data.user.id||!['client','pro','admin','subAdmin','moderator'].includes(data.user.role))throw unavailable();
 return data;
}
