import {db,json} from '@/lib/api-helpers';
import {requireAdmin} from '@/lib/rbac';
import {recoverForumAudit} from '@/lib/forum-security.mjs';
export async function POST(req){
 try{const D=await db();if(!await requireAdmin(req,D))return json({error:'forbidden'},403);return json(await recoverForumAudit(D));}
 catch{return json({error:'Forum audit recovery unavailable'},503);}
}
