// Read-only reconciliation of independently supplied, same-scope provider statements.
const count=v=>Number.isSafeInteger(v)&&v>=0;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function reconcileProviderDay(ledger,statement){
  if(!ledger||!statement||!['groq','google_places'].includes(ledger.provider)||!day(ledger.day)
    ||ledger.provider!==statement.provider||ledger.day!==statement.day
    ||typeof ledger.scope!=='string'||!ledger.scope.trim()||ledger.scope!==statement.scope
    ||statement.currency!=='USD'||!count(ledger.attempts)||!count(ledger.reservedMicroUsd)
    ||!count(statement.billedMicroUsd)||!count(statement.billableRequests)
    ||typeof statement.evidenceId!=='string'||!statement.evidenceId.trim()
    ||statement.evidenceId.length>128)throw Error('RECONCILIATION_INPUT_INVALID');
  const costVariance=statement.billedMicroUsd-ledger.reservedMicroUsd;
  const requestVariance=statement.billableRequests-ledger.attempts;
  const flags=[];
  if(costVariance>0)flags.push('BILLED_ABOVE_RESERVATION');
  if(requestVariance>0)flags.push('BILLED_REQUESTS_ABOVE_ATTEMPTS');
  if(requestVariance<0)flags.push('UNACCOUNTED_OR_UNBILLED_ATTEMPTS');
  if(statement.final!==true)flags.push('STATEMENT_NOT_FINAL');
  return {provider:ledger.provider,day:ledger.day,scope:ledger.scope,evidenceId:statement.evidenceId,
    reservedMicroUsd:ledger.reservedMicroUsd,billedMicroUsd:statement.billedMicroUsd,
    attemptCount:ledger.attempts,billableRequests:statement.billableRequests,costVariance,requestVariance,
    flags,status:flags.length?'REVIEW_REQUIRED':'WITHIN_RESERVATION',automaticAdjustment:false};
}
