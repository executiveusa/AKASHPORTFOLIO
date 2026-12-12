import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
const db=new PGlite()
await db.exec('create role anon;create role authenticated;create role service_role bypassrls;')
await db.exec(readFileSync('supabase/migrations/011_observatory_sessions.sql','utf8'))
await db.exec('set role service_role')
createServer(async(req,res)=>{
const url=new URL(req.url,'http://localhost')
let raw='';for await(const chunk of req)raw+=chunk
let b=JSON.parse(raw||'{}')
res.setHeader('Content-Type','application/json')
const send=v=>res.end(JSON.stringify(v))
try{
if(url.pathname.includes('/chat/completions')){
await new Promise(r=>setTimeout(r,100))
return send({choices:[{message:{content:'## DECISIÓN\nValidar el informe de prueba\n## PRÓXIMAS ACCIONES\nRevisar MXN 500 | Alex | mañana'}}]})}
if(!url.pathname.endsWith('observatory_sessions')) return send([])
const param=n=>url.searchParams.get(n)?.slice(3)
if(req.method==='POST'){await db.query('insert into observatory_sessions(id,owner_email,topic) values($1,$2,$3)',[b.id,b.owner_email,b.topic]);return send([])}
if(req.method==='PATCH' && b.review){
if(param('status')!=='ready'||param('approval_required')!=='true'||url.searchParams.get('review')!=='is.null')throw new Error('missing condition')
const result=await db.query("update observatory_sessions set review=$1,reviewed_at=$2 where id=$3 and owner_email=$4 and review is null and status='ready' and approval_required returning review",[b.review,b.reviewed_at,param('id'),param('owner_email')])
return send(result.rows)}
if(req.method==='PATCH'){
const result=await db.query('update observatory_sessions set status=$1, decisions=$2,closed_at=$3,approval_required=$4, coherence=$5 where id=$6 and owner_email=$7 returning id',[b.status,b.decisions||[],b.closed_at,b.approval_required||false,b.coherence??null,param('id'),param('owner_email')])
console.log(b.status);return send(result.rows[0])}
const rows=(await db.query('select * from observatory_sessions where owner_email=$1 and ($2::uuid is null or id=$2) order by started_at desc limit 1',[param('owner_email'),param('id')||null])).rows
return send(req.headers.accept?.includes('object')?rows[0]??null:rows)
}catch(e){console.log(e.message);res.statusCode=500;send({message:'fixture error'})}
}).listen(3220,'127.0.0.1',()=>console.log('ready'))
