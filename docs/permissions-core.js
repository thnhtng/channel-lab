export const roles=['studio:Owner','studio:Manager','studio:Editor','studio:Editor (Limited)','studio:Viewer','studio:Viewer (Limited)','brand:Owner','brand:Manager','brand:Primary Owner'];
export const isPrimary=t=>t.role==='brand:Primary Owner';
export const validId=id=>/^UC[A-Za-z0-9_-]{22}$/.test(id);
export const eligibleAt=t=>{if(!isPrimary(t)||!t.acceptedAt)return null;const n=Date.parse(t.acceptedAt);return Number.isFinite(n)?n+7*86400000:null};
export function transition(t,next,now=Date.now(),acceptedAt){
 const allowed={planned:['invited','cancelled'],invited:['accepted','cancelled'],accepted:['done','cancelled'],done:[],cancelled:[]};
 if(!allowed[t.status]?.includes(next))throw Error('Invalid transition');
 if(next==='accepted'){const n=Date.parse(acceptedAt||new Date(now).toISOString());if(!Number.isFinite(n)||n>now)throw Error('Invalid acceptance date');t={...t,acceptedAt:new Date(n).toISOString()}}
 if(next==='done'&&isPrimary(t)&&(eligibleAt(t)===null||now<eligibleAt(t)))throw Error('Owner waiting period not complete');
 return {...t,status:next,updatedAt:new Date(now).toISOString()};
}
export function newTasks(channels,email,role,existing,now=Date.now()){
 email=String(email).trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!roles.includes(role))throw Error('Invalid recipient or role');
 const seen=new Set(existing.filter(t=>t.status!=='cancelled').map(t=>[t.channelId,t.email,t.role].join('|'))),out=[];
 for(const c of channels){if(!validId(c.id))continue;const key=[c.id,email,role].join('|');if(seen.has(key))continue;seen.add(key);out.push({id:crypto.randomUUID(),channelId:c.id,title:String(c.title).slice(0,150),email,role,status:'planned',createdAt:new Date(now).toISOString()})}
 return out;
}
export function csvCell(v){let s=String(v??'');if(/^[\s=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
