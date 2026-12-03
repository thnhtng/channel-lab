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

export function filterTasks(tasks,query='',status=''){
 const q=String(query).trim().toLowerCase();
 return tasks.filter(t=>(!status||t.status===status)&&(!q||[t.title,t.channelId,t.email,t.role].some(v=>String(v??'').toLowerCase().includes(q))));
}
export function permissionSummary(tasks,now=Date.now()){
 return {planned:tasks.filter(t=>t.status==='planned').length,invited:tasks.filter(t=>t.status==='invited').length,accepted:tasks.filter(t=>t.status==='accepted').length,done:tasks.filter(t=>t.status==='done').length,cancelled:tasks.filter(t=>t.status==='cancelled').length,primaryReady:tasks.filter(t=>t.status==='accepted'&&isPrimary(t)&&eligibleAt(t)!==null&&eligibleAt(t)<=now).length};
}
export function validateBackup(value){
 if(!value||value.version!==1||!Array.isArray(value.tasks)||!Array.isArray(value.logs)||value.tasks.length>10000||value.logs.length>500)throw Error('Invalid backup format');
 const seen=new Set(),statuses=['planned','invited','accepted','done','cancelled'];
 const str=(v,n)=>typeof v==='string'&&v.length<=n;
 const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const tasks=value.tasks.map(t=>{
  if(!t||!str(t.id,80)||!t.id||seen.has(t.id)||!validId(t.channelId)||!str(t.title,150)||!str(t.email,254)||!/^\S+@\S+\.\S+$/.test(t.email)||!roles.includes(t.role)||!statuses.includes(t.status)||!date(t.createdAt)||t.updatedAt!==undefined&&!date(t.updatedAt)||t.acceptedAt!==undefined&&!date(t.acceptedAt)||['accepted','done'].includes(t.status)&&!date(t.acceptedAt))throw Error('Invalid task in backup');
  seen.add(t.id);return {id:t.id,channelId:t.channelId,title:t.title,email:t.email,role:t.role,status:t.status,createdAt:t.createdAt,...(t.updatedAt?{updatedAt:t.updatedAt}:{}),...(t.acceptedAt?{acceptedAt:t.acceptedAt}:{})};
 });
 const logs=value.logs.map(l=>{if(!l||!date(l.at)||!str(l.msg,1000))throw Error('Invalid log in backup');return {at:l.at,msg:l.msg}});
 return {tasks,logs};
}
