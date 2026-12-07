import {db,json} from '@/lib/api-helpers';
import {loadCatalog} from '@/lib/trade-catalog.mjs';
export async function GET(){try{const c=await loadCatalog(await db());return json(c.trades.filter(t=>t.active!==false).map(t=>({id:t.id,name:t.name,slug:t.slug,industryId:t.industryId,industryName:c.industries.find(i=>i.id===t.industryId)?.name??'',skills:c.skills.filter(s=>{try{return c.skill(s.id).tradeId===t.id}catch{return false}}).map(s=>({id:s.id,name:s.name,slug:s.slug,tradeId:t.id}))})));}catch{return json({error:'Catalog unavailable'},503)}}
