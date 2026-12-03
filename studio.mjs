import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import path from 'node:path';
const MAX=100*1024*1024;
export function validateDraft(o){
 if(!o||typeof o!=='object'||Array.isArray(o))throw Error('Invalid draft');
 const title=String(o.title||'').trim(),description=String(o.description||'').trim(),privacy=o.privacy;
 if(!title||[...title].length>100||Buffer.byteLength(description)>5000||!['private','unlisted','public'].includes(privacy))throw Error('Invalid title, description or visibility');
 if(typeof o.madeForKids!=='boolean'||typeof o.synthetic!=='boolean')throw Error('Audience and synthetic content declarations are required');
 const due=o.due?Date.parse(o.due):null;if(due!==null&&!Number.isFinite(due))throw Error('Invalid schedule');
 return {title,description,privacy,madeForKids:o.madeForKids,synthetic:o.synthetic,due};
}
export function nextOffset(range,total){if(!range)return 0;const m=/^bytes=0-(\d+)$/.exec(range);if(!m||+m[1]>=total)throw Error('Invalid upload range');return +m[1]+1}
export function draftIdeas({topic='',format='',language='English'}={}){topic=String(topic).trim().slice(0,120);format=String(format).trim().slice(0,100);if(!topic)throw Error('Topic required');return {mode:'template',title:(topic+' | '+format).slice(0,100),description:'Explore '+topic+' through an original '+(format||'short video')+'.',hooks:['What happens when '+topic+'?','A closer look at '+topic,'Can you predict the ending?'],language,notes:'Template ideas only; review language, accuracy, originality and disclosure.'}}
export function createStudio({db,persist,data,channel,accessFor,yt,fail,log}){
 db.jobs??={};db.experiments??={};db.uploadAttempts??={};
 const media=path.join(data,'media');let busy=false,staging=false;
 const safe=j=>{const {session,hash,...rest}=j;return rest};
 const lookup=id=>{if(!Object.hasOwn(db.jobs,id))fail('Unknown job',404);return db.jobs[id]};
 const filename=id=>path.join(media,id+'.mp4');
 const remove=async id=>{await unlink(filename(id)).catch(e=>{if(e.code!=='ENOENT')throw e})};
 async function body(req,max){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>max)fail('Request too large',413);chunks.push(c)}return Buffer.concat(chunks)}
 async function parse(req){try{return JSON.parse(await body(req,32768))}catch(e){if(e.status)throw e;fail('Invalid JSON')}}
 function check(ok,msg){if(!ok)fail(msg)}
 async function execute(j){
  check(!busy,'Another upload is active');check(j.approvedAt&&['approved','interrupted'].includes(j.status),'Approve job first');check(!j.due||Date.now()>=j.due,'Job not due yet');
  const c=channel(j.channelId);check(c.canUpload,'Reconnect with upload permission');
  busy=true;j.status='uploading';await persist();
  try{
   const bytes=await readFile(filename(j.id));check(createHash('sha256').update(bytes).digest('hex')===j.hash,'Media changed');
   const access=await accessFor(c);const own=await yt('channels',{part:'id',mine:'true'},access);check(own.items?.length===1&&own.items[0].id===j.channelId,'Authorized channel mismatch');
   const headers={Authorization:'Bearer '+access};
   async function transfer(url,options){const u=new URL(url);if(u.origin!=='https://www.googleapis.com'||!u.pathname.startsWith('/upload/youtube/v3/videos'))throw Error('Unexpected upload URL');return fetch(u,{...options,redirect:'manual',signal:AbortSignal.timeout(120000)})}
   if(!j.session){
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    check((db.uploadAttempts[day]||0)<100,'Local daily upload budget exhausted');
    db.uploadAttempts[day]=(db.uploadAttempts[day]||0)+1;j.status='initiating';await persist();
    const r=await transfer('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{method:'POST',headers:{...headers,'Content-Type':'application/json','X-Upload-Content-Type':'video/mp4','X-Upload-Content-Length':String(bytes.length)},body:JSON.stringify({snippet:{title:j.title,description:j.description,categoryId:'22'},status:{privacyStatus:j.privacy,selfDeclaredMadeForKids:j.madeForKids,containsSyntheticMedia:j.synthetic}})});
    if(!r.ok)throw Error('Upload initiation HTTP '+r.status);j.session=r.headers.get('location');if(!j.session)throw Error('Missing session URI');j.status='uploading';await persist();
   }
   const finish=async r=>{const v=await r.json();if(!v.id)throw Error('Missing video ID');j.videoId=v.id;j.status='uploaded';j.completedAt=new Date().toISOString();delete j.session;delete j.error;log('Uploaded video '+v.id);await persist();await remove(j.id)};
   let r=await transfer(j.session,{method:'PUT',headers:{...headers,'Content-Length':'0','Content-Range':'bytes */'+bytes.length}});
   if(r.ok)return await finish(r);if(r.status!==308)throw Error('Upload status HTTP '+r.status+'; reconcile in Studio if expired');
   let offset=nextOffset(r.headers.get('range'),bytes.length);
   while(offset<bytes.length){const end=Math.min(offset+8*1024*1024,bytes.length);r=await transfer(j.session,{method:'PUT',headers:{...headers,'Content-Type':'video/mp4','Content-Length':String(end-offset),'Content-Range':'bytes '+offset+'-'+(end-1)+'/'+bytes.length},body:bytes.subarray(offset,end)});if(r.ok)return await finish(r);if(r.status!==308)throw Error('Upload transfer HTTP '+r.status);const next=nextOffset(r.headers.get('range'),bytes.length);if(next<=offset)throw Error('Upload stalled');offset=next}
   throw Error('Completion not confirmed');
  }catch(e){j.status=j.status==='uploaded'?'uploaded':j.session?'interrupted':j.status==='initiating'?'reconcile':'approved';j.error=String(e.message||'Upload failed').slice(0,300);await persist();throw e}finally{busy=false}
 }
 const handler=async(req,res,url,json)=>{
 const p=url.pathname,method=req.method;
 if(method==='GET'&&p==='/api/studio/state')return json(res,200,{jobs:Object.values(db.jobs).map(safe),experiments:Object.values(db.experiments)});
 if(method!=='POST')return json(res,404,{error:'Not found'});
 if(p==='/api/studio/draft'){
  check(!staging,'Another file is being staged');staging=true;try{
   let meta;try{meta=JSON.parse(decodeURIComponent(req.headers['x-draft']||''));meta={...meta,...validateDraft(meta)}}catch(e){fail(e.message)}
   const c=channel(meta.channelId);check(c.canUpload,'Connect with upload scope first');
   check(req.headers['content-type']==='video/mp4','Only MP4 supported');const bytes=await body(req,MAX);
   check(bytes.length>12&&bytes.subarray(4,8).toString()==='ftyp','Invalid MP4 header');
   const hash=createHash('sha256').update(bytes).digest('hex');
   check(!Object.values(db.jobs).some(j=>j.hash===hash),'Identical media already staged or uploaded; choose original content');
   const {title,description,privacy,madeForKids,synthetic,due}=meta;const id=randomUUID();
   await mkdir(media,{recursive:true,mode:0o700});await writeFile(filename(id),bytes,{mode:0o600,flag:'wx'});
   const j={id,channelId:c.id,title,description,privacy,madeForKids,synthetic,due,hash,status:'draft',size:bytes.length,createdAt:new Date().toISOString()};db.jobs[id]=j;await persist();return json(res,201,safe(j));
  }finally{staging=false}
 }
 const m=/^\/api\/studio\/jobs\/([a-f0-9-]{36})\/(approve|run|cancel)$/.exec(p);
 if(m){const j=lookup(m[1]),action=m[2];if(action==='approve'){check(j.status==='draft','Only drafts can be approved');const o=await parse(req);check(o.confirm===true&&o.channelId===j.channelId&&o.privacy===j.privacy,'Explicit channel and visibility consent required');j.approvedAt=new Date().toISOString();j.status='approved';await persist()}else if(action==='run'){await execute(j)}else{check(['draft','approved'].includes(j.status),'Cannot cancel started upload');await remove(j.id);delete db.jobs[j.id];await persist();return json(res,200,{ok:true})}return json(res,200,safe(j))}
 if(p==='/api/studio/experiment'){const o=await parse(req);const name=String(o.name||'').trim().slice(0,120),hypothesis=String(o.hypothesis||'').trim().slice(0,1000);check(name&&hypothesis,'Name and hypothesis required');const id=randomUUID();db.experiments[id]={id,name,hypothesis,variantA:String(o.variantA||'').slice(0,500),variantB:String(o.variantB||'').slice(0,500),metric:String(o.metric||'').slice(0,100),createdAt:new Date().toISOString(),observations:''};await persist();return json(res,201,db.experiments[id])}
 if(p==='/api/studio/observations'){const o=await parse(req);check(Object.hasOwn(db.experiments,o.id),'Unknown experiment');db.experiments[o.id].observations=String(o.observations||'').slice(0,4000);await persist();return json(res,200,db.experiments[o.id])}
 if(p==='/api/studio/ideas'){const o=await parse(req);let result;try{result=draftIdeas(o)}catch(e){fail(e.message)}return json(res,200,result)}
 return json(res,404,{error:'Not found'});
 };
 handler.purgeChannel=async id=>{check(!busy&&!staging,'Wait for active upload or staging to finish');for(const j of Object.values(db.jobs))if(j.channelId===id){await remove(j.id);delete db.jobs[j.id]}await persist()};
 for(const j of Object.values(db.jobs))if(['uploading','initiating'].includes(j.status))j.status=j.session?'interrupted':'reconcile';
 return handler;
}
