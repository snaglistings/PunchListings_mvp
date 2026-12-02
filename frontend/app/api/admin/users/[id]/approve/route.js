import {db,json} from '@/lib/api-helpers';
import {requireAdmin} from '@/lib/rbac';
import {sendTransactional} from '@/lib/transactional-email';
export async function POST(req,{params}) {
 const D=await db(), actor=await requireAdmin(req,D);
 if(!actor) return json({error:'forbidden'},403);
 const {id}=await params;
 const user=await D.collection('users').findOne({id,role:'pro'});
 if(!user) return json({error:'not found'},404);
 if(user.emailVerified!==true) return json({error:'Email verification required'},409);
 const result=await D.collection('users').updateOne({id,role:'pro',email:user.email,emailVerified:true,professionalApprovedAt:{$exists:false}},{$set:{professionalApprovedAt:new Date(),professionalApprovedBy:actor.id}});
 if(result.modifiedCount) await sendTransactional({name:'pro-approved',eventId:id,to:user.email,firstName:user.firstName,path:'/pro/dashboard'}).catch(()=>console.warn('[email] approval event failed'));
 return json({ok:true,changed:!!result.modifiedCount});
}
