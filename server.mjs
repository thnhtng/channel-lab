import http from 'node:http';
import {createStudio} from './studio.mjs';
import {readFile,mkdir,writeFile,rename,chmod} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(fileURLToPath(import.meta.url));
const data=process.env.CHANNEL_LAB_DATA_DIR||path.join(root,'.data');
const port=Number(process.env.PORT||8765), origin='http://127.0.0.1:'+port;
const client=process.env.GOOGLE_CLIENT_ID,secret=process.env.GOOGLE_CLIENT_SECRET;
const configured=!!(client&&secret), callback=origin+'/oauth/callback';
const scopes=['https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/yt-analytics.readonly'];
const uploadScope='https://www.googleapis.com/auth/youtube.upload';
const tokenEndpoint='https://oauth2.googleapis.com/token';
await mkdir(data,{recursive:true,mode:0o700});
const keyPath=path.join(data,'vault.key'), dbPath=path.join(data,'vault.enc');
if(!existsSync(keyPath)) {try{await writeFile(keyPath,randomBytes(32),{mode:0o600,flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e}}
const key=await readFile(keyPath);if(key.length!==32)throw Error('Invalid vault key');
await chmod(keyPath,0o600);
export function seal(obj,k=key){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',k,iv);return Buffer.concat([iv,c.update(JSON.stringify(obj)),c.final(),c.getAuthTag()])}
export function unseal(buf,k=key){const d=createDecipheriv('aes-256-gcm',k,buf.subarray(0,12));d.setAuthTag(buf.subarray(-16));return JSON.parse(Buffer.concat([d.update(buf.subarray(12,-16)),d.final()]).toString())}
let db=existsSync(dbPath)?unseal(await readFile(dbPath)):{channels:{},logs:[]};
let writes=Promise.resolve();function persist(){const payload=seal(db);const task=writes.catch(()=>{}).then(async()=>{await writeFile(dbPath+'.tmp',payload,{mode:0o600});await rename(dbPath+'.tmp',dbPath)});writes=task;return task}
function log(message){db.logs.unshift({time:new Date().toISOString(),message});db.logs=db.logs.slice(0,200)}
const sessions=new Map(),pending=new Map();
function newId(){return randomBytes(32).toString('base64url')}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))}
function fail(message,status=400){const e=Error(message);e.status=status;throw e}
function session(req,res){const sid=(req.headers.cookie||'').match(/(?:^|;\s*)cl_session=([\w-]+)/)?.[1];let s=sessions.get(sid);if(!s||s.exp<Date.now()){for(const [k,v] of sessions)if(v.exp<Date.now())sessions.delete(k);const id=newId();s={id,csrf:newId(),exp:Date.now()+12*3600e3};sessions.set(id,s);res.setHeader('Set-Cookie','cl_session='+id+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200')}return s}
function csrf(req,s){if(req.headers.origin!==origin||req.headers['x-csrf-token']!==s.csrf)fail('Invalid request origin or CSRF token',403)}
async function request(url,options={}){let r;try{r=await fetch(url,{...options,signal:AbortSignal.timeout(20000),redirect:'error'})}catch{fail('Google API network request failed',502)}let obj;try{obj=await r.json()}catch{obj={}}if(!r.ok)fail('Google API request failed (HTTP '+r.status+')',r.status===401?401:502);return obj}
function googleToken(params){return request(tokenEndpoint,{method:'POST',body:new URLSearchParams({client_id:client,client_secret:secret,...params})})}
const api='https://www.googleapis.com/youtube/v3/';
function yt(endpoint,params,access){return request(api+endpoint+'?'+new URLSearchParams(params),{headers:{Authorization:'Bearer '+access}})}
async function accessFor(ch){if(ch.expires>Date.now()+60000)return ch.access;if(!ch.refresh)fail('Reconnect channel to renew access',401);let t=await googleToken({grant_type:'refresh_token',refresh_token:ch.refresh});ch.access=t.access_token;ch.expires=Date.now()+t.expires_in*1000;if(t.refresh_token)ch.refresh=t.refresh_token;await persist();return ch.access}
function channel(id){const ch=db.channels[id];if(!ch)fail('Unknown connected channel',404);return ch}
function publicChannel(c){return {id:c.id,title:c.title,handle:c.handle,connectedAt:c.connectedAt,statistics:c.statistics,canUpload:!!c.canUpload}}
export function reportDates(end=new Date()){const last=new Date(end);last.setUTCDate(last.getUTCDate()-1);const first=new Date(last);first.setUTCDate(first.getUTCDate()-29);return {startDate:first.toISOString().slice(0,10),endDate:last.toISOString().slice(0,10)}}
const studio=createStudio({db,persist,data,channel,accessFor,yt,fail,log});
const routes={'/':'index.html','/index.html':'index.html','/live':'live.html','/live.js':'live.js','/studio':'studio.html','/studio.js':'studio.js'};
export const server=http.createServer(async(req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');try{
if(req.headers.host!=='127.0.0.1:'+port)fail('Use '+origin,403);
const url=new URL(req.url,origin),p=url.pathname,s=session(req,res);
if(req.method==='GET'&&routes[p]&&Object.hasOwn(routes,p)){const f=routes[p];res.writeHead(200,{'Content-Type':f.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});return res.end(await readFile(path.join(root,f)))}
if(req.method==='GET'&&p==='/api/status')return json(res,200,{configured,csrf:s.csrf,channels:Object.values(db.channels).map(publicChannel),logs:db.logs});
if(req.method==='POST')csrf(req,s);
if(p.startsWith('/api/studio/'))return await studio(req,res,url,json);
if(req.method==='POST'&&p==='/api/connect'){
 if(!configured)fail('Configure Google OAuth in .env first');
 for(const [k,v] of pending)if(v.exp<Date.now())pending.delete(k);
 const state=newId(),verifier=newId(),wanted=url.searchParams.get('upload')==='1'?[...scopes,uploadScope]:scopes;pending.set(state,{sid:s.id,verifier,wanted,exp:Date.now()+600000});
 const params=new URLSearchParams({client_id:client,redirect_uri:callback,response_type:'code',scope:wanted.join(' '),access_type:'offline',prompt:'consent select_account',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
 return json(res,200,{url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
}
if(req.method==='GET'&&p==='/oauth/callback'){
 const state=url.searchParams.get('state'),auth=pending.get(state);pending.delete(state);
 if(!auth||auth.sid!==s.id||auth.exp<Date.now())fail('Expired or invalid OAuth state',403);
 if(url.searchParams.get('error')){res.writeHead(303,{Location:'/live?error=denied'});return res.end()}
 const code=url.searchParams.get('code');if(!code)fail('No authorization code');
 const t=await googleToken({code,code_verifier:auth.verifier,redirect_uri:callback,grant_type:'authorization_code'});
 const granted=new Set((t.scope||'').split(' '));if(auth.wanted.some(v=>!granted.has(v)))fail('Requested scopes were not granted');
 const found=await yt('channels',{part:'snippet,statistics',mine:'true',maxResults:'50'},t.access_token);
 if(found.items?.length!==1)fail('Select exactly one YouTube channel in the Google account chooser');
 const c=found.items[0],old=db.channels[c.id];if(!t.refresh_token&&!old?.refresh)fail('No refresh token; reconnect with consent');
 db.channels[c.id]={id:c.id,title:c.snippet.title,handle:c.snippet.customUrl||'',statistics:c.statistics,canUpload:granted.has(uploadScope),access:t.access_token,refresh:t.refresh_token||old.refresh,expires:Date.now()+t.expires_in*1000,connectedAt:new Date().toISOString()};log('Connected '+c.id);await persist();res.writeHead(303,{Location:'/live?connected=1'});return res.end();
}
const m=p.match(/^\/api\/channels\/(UC[\w-]{22})\/(refresh|analytics|disconnect)$/);
if(m&&req.method==='POST'){
 const c=channel(m[1]);if(m[2]==='disconnect'){
  const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',body:new URLSearchParams({token:c.refresh||c.access}),signal:AbortSignal.timeout(10000)});if(!r.ok)fail('Google revocation failed; connection retained. Revoke in Google account and retry.',502);
  await studio.purgeChannel(c.id);delete db.channels[c.id];log('Disconnected '+c.id);await persist();return json(res,200,{ok:true});
 }
 const access=await accessFor(c);
 if(m[2]==='refresh'){const result=await yt('channels',{part:'snippet,statistics',id:c.id},access);const item=result.items?.[0];if(!item)fail('Channel not returned');c.title=item.snippet.title;c.handle=item.snippet.customUrl||'';c.statistics=item.statistics;log('Refreshed '+c.id);await persist();return json(res,200,publicChannel(c))}
 const params={ids:'channel=='+c.id,...reportDates(),metrics:'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained',dimensions:'day',sort:'day'};
 const result=await request('https://youtubeanalytics.googleapis.com/v2/reports?'+new URLSearchParams(params),{headers:{Authorization:'Bearer '+access}});return json(res,200,{...params,columnHeaders:result.columnHeaders||[],rows:result.rows||[]});
}
return json(res,404,{error:'Not found'});
}catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Server operation failed'});else res.end()}});
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))server.listen(port,'127.0.0.1',()=>console.log('Channel Lab: '+origin));
