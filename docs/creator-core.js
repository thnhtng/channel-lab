const validId=id=>/^UC[A-Za-z0-9_-]{22}$/.test(id);
export function prepareBatch({name,handle,count,start,description=''},existing=[]){
 name=String(name??'').trim();handle=String(handle??'').trim().replace(/^@/,'');count=Number(count);start=Number(start);
 if(!name||name.length>85||!/^[A-Za-z0-9_-]{3,22}$/.test(handle)||!Number.isInteger(count)||count<1||count>100||!Number.isInteger(start)||start<1||start>999900)throw Error('Invalid batch configuration');
 const seen=new Set(existing.map(x=>x.handle.toLowerCase())),out=[];
 for(let i=start;i<start+count;i++){const suffix=String(i).padStart(3,'0'),h='@'+handle+suffix;if(seen.has(h.toLowerCase()))continue;seen.add(h.toLowerCase());out.push({id:crypto.randomUUID(),name:name+' '+suffix,handle:h,description:String(description).slice(0,1000),status:'planned',createdAt:new Date().toISOString()})}return out
}
export function verifyPlan(plan,channel,all,now=Date.now()){
 if(!plan||!['planned','opened'].includes(plan.status)||!validId(channel?.id)||!channel.title)throw Error('Invalid plan or authorized channel');
 if(all.some(p=>p.id!==plan.id&&p.channelId===channel.id))throw Error('Channel ID already linked to another plan');
 return {...plan,status:'verified',channelId:channel.id,verifiedAt:new Date(now).toISOString(),verifiedTitle:String(channel.title).slice(0,150),verifiedHandle:String(channel.handle||'').slice(0,100)};
}
export function loadPlans(raw){
 if(!Array.isArray(raw))return [];
 const seen=new Set(),ids=new Set(),handles=new Set();return raw.filter(p=>{if(!p||typeof p.id!=='string'||seen.has(p.id)||typeof p.name!=='string'||p.name.length>100||typeof p.handle!=='string'||!/^@[A-Za-z0-9_-]{4,30}$/.test(p.handle)||handles.has(p.handle.toLowerCase())||typeof p.description!=='string'||!['planned','opened','verified'].includes(p.status)||p.status==='verified'&&(!validId(p.channelId)||ids.has(p.channelId)))return false;seen.add(p.id);handles.add(p.handle.toLowerCase());if(p.status==='verified')ids.add(p.channelId);return true}).slice(0,10000)
}
