import {reconcileLeadPurchases} from './lead-purchase-ledger.mjs';
import {evaluateGuaranteePurchase} from './queue-bootstrap.js';
import {reconcileBoosts} from './boost-ledger.mjs';
import {reconcileAdjustments} from './admin-adjustment-ledger.mjs';
import {reconcileRefunds} from './refund-ledger.mjs';
import {getDb} from './mongodb.js';
import {shouldInitializeRuntime} from './build-safety.mjs';
import {reconcilePendingReferrals,redeemReferral} from './referral-ledger.mjs';
import {googleReferralRecoveryAllowed,reconcileGoogleRegistrationReferrals} from './google-referral-recovery.mjs';
let started=false;
export function bootReferralRecovery(){
 if(started||!shouldInitializeRuntime())return;
 started=true;
 const run=async()=>{
  try{await reconcilePendingReferrals(await getDb());}
  catch{console.warn('[referral] reconciliation pass unavailable');}
  finally{
   try{if(googleReferralRecoveryAllowed())await reconcileGoogleRegistrationReferrals(await getDb(),redeemReferral);}catch{console.warn('[google referral] recovery pass unavailable');}
   try{await reconcileRefunds(await getDb());}catch{console.warn('[refund] reconciliation pass unavailable');}
   try{await reconcileAdjustments(await getDb());}catch{console.warn('[adjustments] reconciliation pass unavailable');}
   try{await reconcileBoosts(await getDb());}catch{console.warn('[boost] reconciliation pass unavailable');}
   try{await reconcileLeadPurchases(await getDb(),evaluateGuaranteePurchase);}catch{console.warn('[lead purchase] reconciliation pass unavailable');}
   setTimeout(run,60000).unref();
  }
 };
 setTimeout(run,60000).unref();
}
