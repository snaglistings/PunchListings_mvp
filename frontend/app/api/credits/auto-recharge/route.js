import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
async function owner(req,D,proId){
 const user=await getUserFromRequest(req,D);
 return user?.role==='pro'&&typeof proId==='string'&&await D.collection('pro_profiles').findOne({id:proId,userId:user.id});
}
export async function GET(req){
 const D=await db(),pro=await owner(req,D,new URL(req.url).searchParams.get('proId'));
 if(!pro)return json({error:'forbidden'},403);
 return json({enabled:false,threshold:5,amount:20,available:false});
}
export async function POST(req){
 const D=await db(),body=await req.json(),pro=await owner(req,D,body.proId);
 if(!pro)return json({error:'forbidden'},403);
 if(body.enabled!==false)return json({error:'Verified automatic recharge is not available'},409);
 await D.collection('pro_profiles').updateOne({_id:pro._id},{$set:{'autoRecharge.enabled':false}});
 return json({ok:true,autoRecharge:{enabled:false}});
}
