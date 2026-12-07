// Bounded, separately approved runtime recovery of committed Google signup referral intents.
import {recoverGoogleRegistrationReferral} from './google-registration.mjs';
import {shouldInitializeRuntime} from './build-safety.mjs';
export function googleReferralRecoveryAllowed(env=process.env){
  return shouldInitializeRuntime(env)&&env.APP_ENV==='production'&&env.NODE_ENV==='production'&&env.GOOGLE_OAUTH_STORAGE_QUALIFIED==='true'&&env.GOOGLE_OAUTH_REGISTRATION_QUALIFIED==='true'&&env.GOOGLE_OAUTH_REFERRAL_RECOVERY_APPROVED==='true';
}
export async function reconcileGoogleRegistrationReferrals(D,redeem,{env=process.env,now=new Date(),limit=25,recover=recoverGoogleRegistrationReferral}={}){
  if(!googleReferralRecoveryAllowed(env))return {disabled:true,scanned:0,completed:0,pending:0,review:0};
  if(typeof redeem!=='function'||!(now instanceof Date)||!Number.isFinite(now.getTime())||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('REFERRAL_RECOVERY_INVALID');
  const c=D.collection('google_registration_referrals');
  const due={status:'pending',$or:[{nextAttemptAt:{$exists:false}},{nextAttemptAt:{$lte:now}}]};
  const rows=await c.find(due).sort({createdAt:1,_id:1}).limit(limit).toArray();
  let completed=0,pending=0,review=0;
  for(const row of rows){
    // A lease is only scheduling control. The existing referral ledger protects grants
    // from duplicate issuance even when a crashed or slow worker overlaps another.
    const attempts=row.attempts??0;
    if(!Number.isSafeInteger(attempts)||attempts<0||attempts>=10||row.userRecordId==null||row.profileRecordId==null){
      const r=await c.updateOne({_id:row._id,...due,attempts:row.attempts??null},{$set:{status:'review_required',lastError:'manual_reconciliation_required',reviewedAt:now}});
      review+=r.modifiedCount===1?1:0;continue;
    }
    const claim=await c.updateOne({_id:row._id,...due,attempts:row.attempts??null},{$inc:{attempts:1},$set:{nextAttemptAt:new Date(now.getTime()+300000)}});
    if(claim.modifiedCount!==1)continue;
    try{
      if(await recover(D,row._id,redeem))completed++;
    }catch{
      const terminal=attempts+1>=10;
      const r=await c.updateOne({_id:row._id,status:'pending',attempts:attempts+1},{$set:{status:terminal?'review_required':'pending',lastError:'reconciliation_required',nextAttemptAt:new Date(now.getTime()+300000)}});
      if(r.modifiedCount===1){if(terminal)review++;else pending++;}
    }
  }
  return {disabled:false,scanned:rows.length,completed,pending,review};
}
