import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { randomInt, createHash } from 'node:crypto'

export const maxDuration = 60
const env = process.env
const reply = (data: any, status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const fail = (error:string,status=400) => reply({error},status)
function read(result:any) {
  if(result.error) throw new Error(result.error.code)
  return result.data
}
const digest = (s:string) => createHash('sha256').update(s).digest('hex')

async function email(to:string, subject:string, text:string, key:string) {
  const res = await fetch('https://api.resend.com/emails',{
    method:'POST',signal:AbortSignal.timeout(7000),
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},
    body:JSON.stringify({from:env.LR_FROM,to:[to],subject,text})
  })
  if(!res.ok) throw new Error('mail')
}

async function deliver(db:any,job:any) {
  const a=read(await db.from('lr_accounts').select('*').eq('id',job.recipient).single())
  const path='/meldingen?project='+job.project
  const title='LightRent · '+job.event
  const body=({Nieuw:'Er is een aanvraag voor jouw materiaal.',Gewijzigd:'Een aanvraag is gewijzigd. Controleer de nieuwe gegevens.',Verwijderd:'Een project met jouw materiaal is verwijderd.',Ingetrokken:'De aanvraag voor jouw materiaal is ingetrokken.'} as any)[job.event]
  if(job.channel==='mail' && a.allow_mail && a.mail && a.address){
    if(!env.LR_ORIGIN?.startsWith('https://')) throw Error('origin')
    await email(a.address,title,body+'\n\nBekijk de aanvraag in LightRent\n'+env.LR_ORIGIN+path,job.id)
  }
  if(job.channel==='push' && a.allow_push && a.push){
    const devices=read(await db.from('lr_devices').select('endpoint,keys').eq('account',a.id))
    const results=await Promise.allSettled(devices.map(async (d:any)=>{
      try {
        await webpush.sendNotification(d,JSON.stringify({title,body,path,tag:job.project}),{
          vapidDetails:{subject:env.VAPID_SUBJECT!,publicKey:env.VAPID_PUBLIC_KEY!,privateKey:env.VAPID_PRIVATE_KEY!},
          TTL:3600,timeout:7000
        })
      } catch(e:any) {
        if(![404,410].includes(e.statusCode)) throw e
        read(await db.from('lr_devices').delete().eq('endpoint',d.endpoint).eq('account',a.id))
      }
    }))
    if(results.some(x=>x.status==='rejected')) throw Error('push')
  }
  read(await db.from('lr_queue').delete().eq('id',job.id))
}

export async function POST(req:Request) {
  if(!env.SUPABASE_SERVICE_ROLE_KEY) return fail('Meldingen zijn nog niet geconfigureerd.',503)
  try {
    const db=createClient(env.NEXT_PUBLIC_SUPABASE_URL!,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
    const auth=req.headers.get('authorization')
    if(env.LR_CRON_SECRET && auth==='Bearer '+env.LR_CRON_SECRET){
      const jobs=read(await db.rpc('lr_claim'))
      const results=await Promise.allSettled(jobs.map((j:any)=>deliver(db,j)))
      const failed=results.filter(x=>x.status==='rejected').length
      return reply({claimed:jobs.length,failed},failed?503:200)
    }
    if(!auth?.startsWith('Bearer ')) return fail('Log eerst in.',401)
    const {data:{user}}=await db.auth.getUser(auth.slice(7))
    if(!user) return fail('Log opnieuw in.',401)
    const id=user.id
    const profile=read(await db.from('profielen').select('rol').eq('id',id).maybeSingle())
    if(!profile) return fail('Geen LightRent-profiel gevonden.',403)
    const admin=profile.rol==='admin' && env.LR_ADMINS?.split(',').map(s=>s.trim()).includes(id)
    const b=await req.json()
    const accounts=()=>db.from('lr_accounts')
    const a=read(await accounts().select('*').eq('id',id).maybeSingle()) || {}
    const save=async (patch:any)=>read(await accounts().update(patch).eq('id',id).select('id').single())
    if(b.action==='load'){
      const rows=read(await db.from('lr_requests').select('*').or('owner_id.eq.'+id+',requester.eq.'+id).order('changed',{ascending:false}))
      const people=read(await db.from('profielen').select('id,naam'))
      const configs=admin?read(await accounts().select('id,label,allow_mail,allow_push')):[]
      const labels:string[]=admin?Array.from(new Set((await Promise.all(['gear','bussen','generators'].map(async t=>read(await db.from(t).select('eigenaar'))))).flat().map(x=>x.eigenaar).filter(Boolean))):[]
      return reply({id,admin:!!admin,people,configs,labels,rows,
        prefs:{allow_push:a.allow_push,allow_mail:a.allow_mail,push:a.push,mail:a.mail,address:a.address||user.email||'',pending:a.pending},
        key:env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? env.VAPID_PUBLIC_KEY:null,mailReady:!!(env.LR_FROM && env.RESEND_API_KEY && env.LR_ORIGIN)})
    }
    if(b.action==='admin'){
      if(!admin) return fail('Alleen voor beheerders.',403)
      if(!read(await db.from('profielen').select('id').eq('id',b.id).maybeSingle())) return fail('Onbekend account.')
      const result=await accounts().upsert({id:b.id,label:b.label||null,allow_push:b.allow_push===true,allow_mail:b.allow_mail===true})
      if(result.error?.code==='23505') return fail('Deze eigenaar is al gekoppeld.')
      read(result)
    } else if(b.action==='decide'){
      const r=read(await db.from('lr_requests').select('*').eq('owner_id',id).eq('project',b.project).eq('state','Open').eq('revision',b.revision).maybeSingle())
      if(!a.label) return fail('Je eigenaarskoppeling is vervallen.',403)
      if(!r) return fail('Aanvraag gewijzigd. Vernieuw eerst de pagina.',409)
      if(!Array.isArray(b.accepted) || b.accepted.some((key:any)=>!Object.hasOwn(r.items,key))) return fail('Ongeldige selectie.')
      const all=Object.keys(r.items)
      const accepted=all.filter(k=>Array.isArray(b.accepted)&&b.accepted.includes(k))
      const state=!accepted.length?'Geweigerd':accepted.length===all.length?'Geaccepteerd':'Aangepast'
      const updated=read(await db.from('lr_requests').update({accepted,state,note:String(b.note||'').trim().slice(0,500),changed:new Date().toISOString()})
        .eq('owner_id',id).eq('project',r.project).eq('revision',r.revision).eq('state','Open').select('project'))
      if(!updated.length) return fail('Deze versie is verlopen.',409)
    } else if(!a.id) return fail('Laat de beheerder eerst je account instellen.',403)
    else if(b.action==='push'){
      if(b.on===true){
        if(!a.allow_push || !env.VAPID_PRIVATE_KEY) return fail('Push is niet beschikbaar.',403)
        const d=b.device
        const url=new URL(d.endpoint)
        if(url.protocol!=='https:' || url.username || url.password || url.port ||
          !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(url.hostname)
          || !d.keys?.auth || !d.keys?.p256dh) return fail('Ongeldig pushabonnement.')
        read(await db.from('lr_devices').upsert({account:id,endpoint:url.href,keys:{auth:d.keys.auth,p256dh:d.keys.p256dh}}))
      } else read(await db.from('lr_devices').delete().eq('account',id))
      await save({push:b.on===true})
    } else if(b.action==='mail'){
      const address=String(b.address||'').trim().toLowerCase()
      if(!b.on) await save({mail:false,pending:null,token:null})
      else if(!a.allow_mail || !env.RESEND_API_KEY) return fail('E-mail is niet beschikbaar.',403)
      else if(!/^[^\s@,<>;]+@[^\s@,<>;]+\.[^\s@,<>;]+$/.test(address)||address.length>254) return fail('Controleer je e-mailadres.')
      else if(address===a.address || (user.email_confirmed_at && address===user.email?.toLowerCase())){
        await save({mail:true,address,pending:null,token:null})
      } else if(b.code){
        if(a.pending!==address || Date.now()-Date.parse(a.sent_at)>600000 || a.attempts>=5) return fail('Vraag een nieuwe code aan.')
        read(await accounts().update({attempts:a.attempts+1}).eq('id',id).eq('attempts',a.attempts).eq('token',a.token).select('id').single())
        if(digest(id+address+b.code)!==a.token) return fail('De code klopt niet.')
        read(await accounts().update({mail:true,address,pending:null,token:null}).eq('id',id).eq('token',a.token).select('id').single())
      } else {
        if(a.sent_at && Date.now()-Date.parse(a.sent_at)<60000) return fail('Wacht een minuut voordat je een nieuwe code aanvraagt.')
        const code=String(randomInt(100000,1000000))
        const token=digest(id+address+code)
        const guard=accounts().update({pending:address,token,sent_at:new Date().toISOString(),attempts:0}).eq('id',id)
        const sent=read(await (a.sent_at?guard.eq('sent_at',a.sent_at):guard.is('sent_at',null)).select('id'))
        if(!sent.length) return fail('Er is al een code aangevraagd.',429)
        await email(address,'Bevestig je LightRent-adres','Je code is '+code+'. Deze is tien minuten geldig. Geen aanvraag gedaan? Negeer deze mail.',token)
        return reply({message:'Controleer je e-mail en vul de code in.'})
      }
    } else return fail('Onbekende actie.')
    return reply({message:'Opgeslagen.'})
  } catch(e) {
    return fail('Actie mislukt. Controleer de configuratie of probeer opnieuw.',503)
  }
}
