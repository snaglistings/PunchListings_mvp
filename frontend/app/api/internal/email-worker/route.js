import {getDb} from '@/lib/mongodb';
import {json} from '@/lib/api-helpers';
import {schedulerAuthorized} from '@/lib/scheduler-auth.mjs';
import {drainEmail} from '@/lib/email-queue.mjs';
import {deliverJobEmail} from '@/lib/job-email';
export async function POST(req){
 if(!schedulerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return json({error:'forbidden'},403);
 if(process.env.TRANSACTIONAL_EMAIL_ENABLED!=='true')return json({processed:0});
 const D=await getDb();
 return json({processed:await drainEmail(D,row=>deliverJobEmail(D,row),5)});
}
