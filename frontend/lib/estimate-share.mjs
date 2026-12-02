import {createHmac,timingSafeEqual} from 'node:crypto';
export function signEstimate(id,expiry,secret){
 if(typeof secret!=='string'||secret.length<32)throw Error('Share secret required');
 return expiry+'.'+createHmac('sha256',secret).update(JSON.stringify([id,expiry])).digest('hex');
}
export function validEstimate(id,token,secret,now=Date.now()){
 if(typeof token!=='string'||!/^\d{13}\.[a-f0-9]{64}$/.test(token))return false;
 const expiry=Number(token.split('.')[0]);
 if(expiry<=now||expiry>now+7*86400000)return false;
 try{return timingSafeEqual(Buffer.from(token),Buffer.from(signEstimate(id,expiry,secret)));}catch{return false;}
}
