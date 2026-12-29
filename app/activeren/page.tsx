'use client'
import {useEffect,useRef,useState} from 'react'
import {supabase} from '@/lib/supabase'

export default function Activate(){
  const token=useRef('')
  const verified=useRef('')
  const [state,setState]=useState('loading')
  const [error,setError]=useState('')
  useEffect(()=>{
    if(token.current) return
    token.current=new URLSearchParams(location.hash.slice(1)).get('invite')||''
    if(token.current) history.replaceState(null,'','/activeren')
    setState(token.current?'ready':'invalid')
  },[])
  async function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(state!=='ready') return
    const fd=new FormData(e.currentTarget)
    const password=String(fd.get('password')||'')
    if(password!==fd.get('repeat')){setError('De wachtwoorden verschillen.');return}
    setState('saving');setError('')
    try{
      if(!verified.current){
        const {data,error}=await supabase.auth.verifyOtp({token_hash:token.current,type:'invite'})
        if(error||!data.session){setState('invalid');return}
        verified.current=data.session.user.id
        token.current=''
      }
      const {data:{user}}=await supabase.auth.getUser()
      if(!user||user.id!==verified.current){setState('invalid');return}
      const {error}=await supabase.auth.updateUser({password})
      if(error){setError('Kies een sterker wachtwoord en probeer opnieuw.');setState('ready');return}
      location.replace('/meldingen')
    }catch{setError('Controleer je verbinding en probeer opnieuw.');setState('ready')}
  }
  return <main className="min-h-screen bg-ink-900 flex items-center justify-center p-5">
    <section className="rounded-2xl bg-white max-w-md w-full p-7 space-y-5">
      <p className="text-sm font-bold">LightRent · LightWork</p>
      <h1 className="text-2xl font-semibold">Welkom bij LightRent</h1>
      {state==='loading'?<p>Uitnodiging laden…</p>:state==='invalid'?<>
        <p>Deze uitnodiging ontbreekt, is verlopen of is al gebruikt. Open de volledige link in je e-mail of vraag Wiegert om een nieuwe uitnodiging.</p>
        <a className="btn btn-primary" href="/login">Inloggen</a>
      </>:<form className="space-y-4" onSubmit={submit}>
        <p>Kies een wachtwoord van minimaal 12 tekens om je account te activeren.</p>
        <label className="block">Nieuw wachtwoord<input className="input mt-1" required name="password" type="password" autoComplete="new-password" minLength={12}/></label>
        <label className="block">Herhaal wachtwoord<input className="input mt-1" required name="repeat" type="password" autoComplete="new-password" minLength={12}/></label>
        {error&&<p role="alert" className="text-red-700">{error}</p>}
        <button className="btn btn-primary w-full" disabled={state==='saving'}>{state==='saving'?'Bezig…':'Account activeren'}</button>
      </form>}
    </section>
  </main>
}
