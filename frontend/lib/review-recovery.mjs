import {uniqueProfile} from './core-integrity.mjs';
import {uniqueScheduleRecord} from './schedule-security.mjs';
import {sameAccountRecordId as same} from './session-record-binding.mjs';
// Durable pending markers live on the review itself. Never recreate a read notification.
export async function recoverReview(D,review,pro){
 const reviews=D.collection('reviews'),profiles=D.collection('pro_profiles');
 let summaryPending=review.summaryPending!==false,notificationPending=review.notificationPending!==false;
 const saved=await reviews.findOne({_id:review._id,id:review.id});
 if(!saved||saved.id!==review.id||!same(saved._id,review._id)||await reviews.findOne({id:review.id,_id:{$ne:review._id}})||!same(saved.proDocumentId,review.proDocumentId)||saved.proUserId!==review.proUserId||!same(saved.jobDocumentId,review.jobDocumentId)||saved.authorId!==review.authorId||saved.proId!==review.proId||saved.jobId!==review.jobId)return {summaryPending,notificationPending};
 summaryPending=saved.summaryPending!==false;notificationPending=saved.notificationPending!==false;
 const current=await uniqueProfile(D,review.proId),job=await uniqueScheduleRecord(D,'jobs',review.jobId);
 // Do not infer historical recipient identity when the original binding is absent.
 if(!current||!same(current._id,review.proDocumentId)||current.userId!==review.proUserId||!same(current._id,pro?._id)||pro.userId!==current.userId||!job||!same(job._id,review.jobDocumentId)||job.clientId!==review.authorId||job.assignedProId!==review.proId||job.status!=='completed')return {summaryPending,notificationPending};
 if(summaryPending){
  try{
   // Preserve the existing rating rather than silently assigning unbound historical reviews to the current owner.
   if(await reviews.findOne({proId:review.proId,$or:[{proDocumentId:{$ne:current._id}},{proUserId:{$ne:current.userId}},{source:'google'},{rating:{$nin:[1,2,3,4,5]}}]}))throw Error('Historical review attribution requires reconciliation');
   const [agg]=await reviews.aggregate([{$match:{proId:review.proId,proDocumentId:current._id,proUserId:current.userId}},{$group:{_id:null,avg:{$avg:'$rating'},count:{$sum:1}}}]).toArray();
   if(!agg||!Number.isFinite(agg.avg)||agg.avg<1||agg.avg>5||!Number.isSafeInteger(agg.count)||agg.count<1)throw Error('Summary unavailable');
   // Review count only increases through the review API; stale snapshots cannot overwrite newer counts.
   const updated=await profiles.updateOne({_id:current._id,id:review.proId,userId:current.userId,$and:[{$or:[{reviewSummaryCount:{$exists:false}},{reviewSummaryCount:{$lte:agg.count}}]},{$or:[{reviewsCount:{$exists:false}},{reviewsCount:{$lte:agg.count}}]}]},{$set:{rating:Math.round(agg.avg*10)/10,reviewsCount:agg.count,reviewSummaryCount:agg.count}});
   if(updated.matchedCount!==1)throw Error('Review summary requires reconciliation');
   const ack=await reviews.updateOne({_id:review._id,proDocumentId:current._id,proUserId:current.userId},{$set:{summaryPending:false}});if(ack.matchedCount!==1)throw Error('Review summary acknowledgement conflict');summaryPending=false;
  }catch{}
 }
 if(notificationPending){
  try{
   const id='review-'+review.id;
   await D.collection('notifications').updateOne({_id:id},{$setOnInsert:{id,userId:pro.userId,type:'review',title:'New review posted',body:'A client submitted a review',link:'/pro/'+review.proId,read:false,createdAt:review.createdAt}},{upsert:true});
   const notice=await D.collection('notifications').findOne({_id:id});
   if(!notice||notice.userId!==current.userId||notice.type!=='review'||notice.link!=='/pro/'+review.proId)throw Error('Review notification identity conflict');
   const ack=await reviews.updateOne({_id:review._id,proDocumentId:current._id,proUserId:current.userId},{$set:{notificationPending:false}});if(ack.matchedCount!==1)throw Error('Review notification acknowledgement conflict');notificationPending=false;
  }catch{}
 }
 return {summaryPending,notificationPending};
}
export async function flushReviewRecovery(D,userId){
 const pro=await uniqueProfile(D,userId,userId);
 if(!pro)return;
 const rows=await D.collection('reviews').find({proId:pro.id,proDocumentId:pro._id,proUserId:pro.userId,$or:[{summaryPending:true},{notificationPending:true}]}).sort({createdAt:1}).limit(20).toArray();
 for(const row of rows)await recoverReview(D,row,pro);
}
