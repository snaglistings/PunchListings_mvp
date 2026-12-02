// Require an explicit offset; reject nonexistent or inconsistent wall times.
export function appointmentInstant(date,time,offset){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!/^([+-](0\d|1[0-4]):[0-5]\d|Z)$/.test(offset))throw Error('Explicit date, time and UTC offset required');
 const local=date+'T'+time+':00';
 const wall=new Date(local+'Z'), instant=new Date(local+offset);
 if(!Number.isFinite(+instant)||!Number.isFinite(+wall)||wall.toISOString().slice(0,16)!==local.slice(0,16))throw Error('Invalid appointment time');
 return instant;
}
