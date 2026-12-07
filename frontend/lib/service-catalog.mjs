// Keep unsuccessful or malformed responses out of array-backed UI state.
// Server and client share the same minimum service record contract.
export function validateServiceCatalog(rows){
 if(!Array.isArray(rows)||rows.some(s=>!s||typeof s!=='object'||Array.isArray(s)||typeof s.id!=='string'||!s.id.trim()||typeof s.name!=='string'||!s.name.trim()||typeof s.slug!=='string'||!s.slug.trim()))throw new Error('Invalid service catalog response');
 const ids=new Set(),slugs=new Set();
 for(const s of rows){
  if(ids.has(s.id)||slugs.has(s.slug))throw new Error('Invalid service catalog response: duplicate identity');
  ids.add(s.id);slugs.add(s.slug);
 }
 return rows;
}
export async function readServiceCatalog(response){
 if(!response.ok)throw new Error('Service catalog request failed (HTTP '+response.status+')');
 let rows;
 try{rows=await response.json();}catch{throw new Error('Invalid service catalog response');}
 return validateServiceCatalog(rows);
}
export const catalogErrorStatus=err=>['MongoServerSelectionError','MongoNetworkError','MongoNetworkTimeoutError','MongoWaitQueueTimeoutError'].includes(err?.name)||err?.message?.startsWith('Invalid service catalog response')?503:500;
