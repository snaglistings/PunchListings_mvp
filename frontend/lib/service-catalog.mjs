// Keep unsuccessful or malformed HTTP responses out of array-backed UI state.
export async function readServiceCatalog(response){
 if(!response.ok)throw new Error('Service catalog request failed (HTTP '+response.status+')');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.some(s=>!s||typeof s.id!=='string'||!s.id.trim()||typeof s.name!=='string'||!s.name.trim()||typeof s.slug!=='string'||!s.slug.trim()))throw new Error('Invalid service catalog response');
 return rows;
}
