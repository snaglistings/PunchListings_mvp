// Shared validation for document creation and revision. Preserve existing
// pricing semantics while rejecting malformed, negative and unsafe amounts.
function amount(value,fallback){
 const raw=value??fallback;
 if(typeof raw!=='number'&&(typeof raw!=='string'||!raw.trim()))throw Error('Invalid document amounts');
 const n=Number(raw);
 if(!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER/100)throw Error('Invalid document amounts');
 return n;
}
export function documentAmounts(input,quoteTotals){
 if(!Array.isArray(input.lineItems)||input.lineItems.length<1||input.lineItems.length>200)throw Error('Add 1–200 line items');
 const lineItems=input.lineItems.map(i=>{
  if(!i||typeof i!=='object'||Array.isArray(i))throw Error('Invalid line item');
  return {desc:String(i.desc||i.description||'').slice(0,500),qty:amount(i.qty,1),unitPrice:amount(i.unitPrice??i.price,0)};
 });
 const markup=amount(input.markup,0),tax=amount(input.tax,0);
 const totals=quoteTotals({lineItems,markup,tax});
 if(Object.values(totals).some(n=>!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER/100))throw Error('Document total exceeds supported range');
 return {lineItems,markup,tax,...totals};
}
