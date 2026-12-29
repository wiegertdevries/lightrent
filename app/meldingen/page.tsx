'use client'
import {useState,useEffect} from 'react'
import AppShell from '@/components/layout/AppShell'
import {supabase} from '@/lib/supabase'
import {Bell, Mail, Check, X} from 'lucide-react'

async function api(data:any){
  const {data:{session}}=await supabase.auth.getSession()
  if(!session) throw Error('Log in om je aanvragen te bekijken.')
  const res=await fetch('/api/meldingen',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(data)})
  const value=await res.json()
  if(!res.ok) throw Error(value.error||'Probeer opnieuw.')
  return value
}
async function subscribe(key:string){
  if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    throw Error('Open LightRent vanaf je beginscherm of gebruik een browser met pushondersteuning.')
  if(await Notification.requestPermission()!=='granted') throw Error('Sta meldingen toe in je apparaatinstellingen.')
  await navigator.serviceWorker.register('/lr-worker.js')
  const reg=await navigator.serviceWorker.ready
  const applicationServerKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  return await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey})
}
const card='rounded-xl border border-ink-100 bg-white p-5 space-y-3'
function Request({r,data,run}:any){
  const keys=Object.keys(r.items)
  const [picked,setPicked]=useState(keys)
  const [note,setNote]=useState('')
  const mine=r.owner_id===data.id
  const active=mine && r.state==='Open'
  const other=data.people.find((p:any)=>p.id===(mine?r.requester:r.owner_id))
  const decide=(accepted:string[])=>run(()=>api({action:'decide',project:r.project,revision:r.revision,accepted,note}))
  const date=(v:string)=>v?v.split('-').reverse().join('-'):'Onbekend'
  return <article className={card}>
    <div className="flex items-start justify-between gap-3">
      <div><p className="text-xs text-ink-400">{mine?'Van ':'Bij '}{other?.naam||'Onbekend'} · versie {r.revision}</p>
      <h2 className="text-lg font-semibold">{r.details.name}</h2></div>
      <span className={'badge '+(active?'badge-amber':r.state==='Geaccepteerd'?'badge-green':'badge-gray')}>{r.state}</span>
    </div>
    <p>{date(r.details.start)} – {date(r.details.end)} {r.details.location}</p>
    {active && <p className="text-ink-500">Vink alleen aan wat je beschikbaar stelt.</p>}
    {keys.map(k=><label key={k} className="flex items-center gap-2">
      {active?<input type="checkbox" checked={picked.includes(k)} onChange={e=>setPicked(e.target.checked?[...picked,k]:picked.filter(x=>x!==k))}/>:r.state==='Open'?null:r.accepted.includes(k)?<Check size={16}/>:<X size={16}/>}
      {r.items[k]}</label>)}
    {r.note && <p className="bg-ink-50 p-3 rounded-lg">{r.note}</p>}
    {active && <>
      <textarea className="input" placeholder="Toelichting voor de aanvrager (optioneel)" aria-label="Toelichting" maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/>
      <div className="flex gap-2 flex-wrap"><button className="btn btn-primary" disabled={!picked.length} onClick={()=>decide(picked)}>{picked.length===keys.length?'Accepteren':'Aangepast accepteren'}</button>
      <button className="btn text-red-700" onClick={()=>{if(confirm('De hele aanvraag voor jouw materiaal weigeren?')) decide([])}}>Weigeren</button></div>
    </>}
    {r.state!=='Verwijderd' && <a className="inline-block underline text-xs" href={'/klussen/'+r.project}>Klus bekijken</a>}
  </article>
}
function Account({person,config,labels,run}:any){
  const [c,set]=useState(config||{})
  return <div className={card}><strong>{person.naam}</strong>
    <label className="block">Eigenaar in inventaris<select className="input mt-1" value={c.label||''} onChange={e=>set({...c,label:e.target.value})}>
    <option value="">Geen koppeling</option>{labels.map((s:string)=><option key={s}>{s}</option>)}</select></label>
    <div className="flex items-center flex-wrap gap-4">
      <label><input type="checkbox" checked={!!c.allow_push} onChange={e=>set({...c,allow_push:e.target.checked})}/> Webpush</label>
      <label><input type="checkbox" checked={!!c.allow_mail} onChange={e=>set({...c,allow_mail:e.target.checked})}/> E-mail</label>
      <button className="btn btn-primary ml-auto" onClick={()=>run(()=>api({...c,action:'admin',id:person.id}))}>Opslaan</button>
    </div></div>
}
export default function Notifications(){
  const [data,set]=useState<any>(null)
  const [busy,lock]=useState(false)
  const [tab,go]=useState('Aanvragen')
  const [msg,say]=useState('')
  const [address,edit]=useState('')
  const [code,enter]=useState('')
  const [project,focus]=useState('')
  async function run(task?:()=>Promise<any>){
    lock(true); say('')
    try{
      const result=await task?.()
      const d=await api({action:'load'})
      set(d);edit(d.prefs.pending||d.prefs.address);enter('');say(result?.message||'')
    }catch(e:any){say(e.message)}finally{lock(false)}
  }
  useEffect(()=>{
    const params=new URLSearchParams(location.search)
    focus(params.get('project')||'')
    if(params.has('beheer')) go('Beheer')
    run()
  },[])
  const p=data?.prefs
  const rows=data?.rows.filter((r:any)=>!project||r.project===project)||[]
  const mail=(on:boolean,verify=false)=>run(()=>api({action:'mail',address,on,code:verify?code:''}))
  return <AppShell><main className="max-w-3xl mx-auto p-4 md:p-8 text-sm text-ink-800 space-y-5">
    <header className="flex justify-between items-center"><h1 className="text-2xl font-semibold">Meldingen</h1>
    <button className="btn btn-sm" disabled={busy} onClick={()=>run()}>Vernieuwen</button></header>
    {msg && <div role="status" className="rounded-lg bg-ink-100 p-3">{msg} {!data && <a className="underline" href="/login">Inloggen</a>}</div>}
    {busy && <p role="status">Bezig…</p>}
    {data && <fieldset disabled={busy} className="space-y-4 min-w-0">
      <nav className="flex flex-wrap gap-2">{['Aanvragen','Voorkeuren',...(data.admin?['Beheer']:[])].map(t=>
        <button key={t} className={'btn '+(tab===t?'btn-primary':'')} onClick={()=>{go(t);say('')}}>{t}</button>)}</nav>
      {tab==='Aanvragen' && <>
        {project && <button className="underline" onClick={()=>{focus('');history.replaceState(null,'','/meldingen')}}>Alle aanvragen tonen</button>}
        {!rows.length && <div className={card}>Geen aanvragen gevonden voor dit account.</div>}
        {rows.map((r:any)=><Request key={r.project+r.owner_id+r.revision+r.state} r={r} data={data} run={run}/>)}
      </>}
      {tab==='Voorkeuren' && <>
        <p>Ontvang een bericht als iemand jouw materiaal aanvraagt, de klus wijzigt of de aanvraag intrekt. Je kunt beide kanalen tegelijk gebruiken.</p>
        <section className={card}>
          <h2 className="flex items-center gap-2 font-semibold"><Bell size={18}/> Webpush · {p.push&&p.allow_push?'Aan':'Uit'}</h2>
          {!p.allow_push?<p>Uitgeschakeld door de beheerder.</p>:!data.key?<p>De pushdienst is nog niet ingesteld.</p>:<>
          <p>Op iPhone open je LightRent in Safari. Kies ‘Deel’ en ‘Zet op beginscherm’. Open daarna het nieuwe icoon en activeer dit toestel.</p>
          <button className="btn btn-primary" onClick={()=>run(async()=>api({action:'push',on:true,device:await subscribe(data.key)}))}>Dit toestel activeren</button></>}
          {p.push && <button className="btn" onClick={()=>run(()=>api({action:'push',on:false}))}>Alle toestellen uitschakelen</button>}
        </section>
        <section className={card}>
          <h2 className="flex items-center gap-2 font-semibold"><Mail size={18}/> E-mail · {p.mail&&p.allow_mail?'Aan':'Uit'}</h2>
          {p.mail && <p>Huidig adres · {p.address}</p>}
          {!p.allow_mail?<p>Uitgeschakeld door de beheerder.</p>:!data.mailReady?<p>De maildienst is nog niet ingesteld.</p>:<>
          <label className="block">Meldingen ontvangen op<input className="input mt-1" type="email" autoComplete="email" value={address} onChange={e=>edit(e.target.value)}/></label>
          {p.pending===address.toLowerCase().trim() && <>
            <input aria-label="Bevestigingscode" className="input" inputMode="numeric" placeholder="Zescijferige code" maxLength={6} value={code} onChange={e=>enter(e.target.value)}/>
            <button disabled={code.length!==6} className="btn btn-primary" onClick={()=>mail(true,true)}>Bevestigen</button>
          </>}
          <button className="btn" onClick={()=>mail(true)}>{p.pending===address?'Nieuwe code aanvragen':'E-mail activeren'}</button></>}
          {(p.mail||p.pending) && <button className="btn" onClick={()=>mail(false)}>E-mail uitschakelen</button>}
        </section>
      </>}
      {tab==='Beheer' && (data.admin?<>
        <p>Koppel elk inventarislabel aan één eigenaar. Geef per account aan welke kanalen de eigenaar zelf kan activeren. Zonder koppeling komen er geen nieuwe aanvragen binnen.</p>
        {data.people.map((person:any)=>{
          const config=data.configs.find((x:any)=>x.id===person.id)
          return <Account key={person.id+JSON.stringify(config)} person={person} config={config} labels={data.labels} run={run}/>
        })}
      </>:<p>Voor dit onderdeel is beheerderstoegang nodig.</p>)}
    </fieldset>}
  </main></AppShell>
}
