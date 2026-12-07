import {preactivationReview} from '../lib/production-preactivation.mjs';
const [expectedRevision,...rest]=process.argv.slice(2);
if(rest.length||!/^[0-9a-f]{40}$/.test(expectedRevision??'')){
 console.error('Usage: node scripts/review-production-config.mjs EXACT_COMMIT_SHA');process.exitCode=2;
}else{
 const result=preactivationReview(process.env,expectedRevision);
 console.log(JSON.stringify(result,null,2));if(!result.pass)process.exitCode=1;
}
