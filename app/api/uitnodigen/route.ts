import {createClient} from '@supabase/supabase-js'

const env = process.env
const reply = (status:number, stage:string) => Response.json({stage},{status,headers:{'Cache-Control':'no-store'}})

// Only a pre-approved, unclaimed invitation in the server-only table can be sent.
// No recipient, URL or account privileges are accepted from the HTTP request.
export async function POST(request:Request) {
  if(!env.LR_CRON_SECRET || request.headers.get('authorization')!=='Bearer '+env.LR_CRON_SECRET)
    return reply(401,'unauthorized')
  if(!env.SUPABASE_SERVICE_ROLE_KEY || !env.RESEND_API_KEY || !env.LR_FROM || !env.LR_ORIGIN?.startsWith('https://'))
    return reply(503,'configuration')
  const {id}=await request.json()
  if(typeof id!=='string') return reply(400,'id')
  const db=createClient(env.NEXT_PUBLIC_SUPABASE_URL!,env.SUPABASE_SERVICE_ROLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  })
  const jobs=()=>db.from('lr_invitations')
  const {data:job,error}=await jobs().update({status:'processing'}).eq('id',id).eq('status','ready')
    .gt('created_at',new Date(Date.now()-3600000).toISOString()).select('*').maybeSingle()
  if(error||!job) return reply(409,'unavailable')
  let stage='invite'
  try {
    const {data,error:err}=await db.auth.admin.generateLink({type:'invite',email:job.email})
    if(err||!data?.properties?.hashed_token||!data.user?.id||data.user.email?.toLowerCase()!==job.email.toLowerCase()||data.user.email_confirmed_at)
      throw Error()
    const uid=data.user.id
    stage='profile'
    const profile=await db.from('profielen').upsert({id:uid,naam:job.naam,email:job.email,rol:'medewerker'},{onConflict:'id',ignoreDuplicates:true})
    if(profile.error) throw Error()
    stage='owner'
    const account=await db.from('lr_accounts').insert({id:uid,label:job.label,allow_push:true,allow_mail:true})
    if(account.error) throw Error()
    stage='mail'
    const link=new URL('/activeren',env.LR_ORIGIN)
    link.hash=new URLSearchParams({invite:data.properties.hashed_token}).toString()
    const text=[
      'Hoi '+job.naam.split(' ')[0]+',','',
      'Wiegert heeft je uitgenodigd voor LightRent. Via de link hieronder kies je je eigen wachtwoord. De link is persoonlijk en eenmalig.','',
      link.href,'',
      'Je materiaal is gekoppeld aan je account. Onder Meldingen kun je aanvragen bekijken, aanpassen, accepteren of weigeren. Kies bij Voorkeuren of je webpush, e-mail of beide wilt ontvangen.','',
      'Groet,','LightWork'
    ].join('\n')
    const sent=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY,'Idempotency-Key':'invite-'+job.id},
      body:JSON.stringify({from:env.LR_FROM,to:[job.email],subject:'Je uitnodiging voor LightRent',text})})
    if(!sent.ok){stage='mail-'+sent.status;throw Error()}
    stage='receipt'
    const receipt=await sent.json()
    const saved=await jobs().update({status:'sent',sent_at:new Date().toISOString(),delivery_id:receipt.id,stage:'sent'}).eq('id',id)
    if(saved.error) throw Error()
    return reply(200,'sent')
  }catch{
    await jobs().update({status:'failed',stage}).eq('id',id)
    return reply(502,stage)
  }
}
