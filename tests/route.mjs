import assert from 'node:assert/strict'
const envStub={SUPABASE_SERVICE_ROLE_KEY:'fake',LR_ADMINS:'owner'}
let uid='owner'
const row={owner_id:'owner',project:'job',revision:2,state:'Open',items:{a:'Lamp',b:'Bus'}}
const dbStub={
 auth:{getUser:async()=>({data:{user:{id:uid}}})},
 from(table){
   let rows=table==='profielen'?[{id:uid,rol:'admin'}]:table==='lr_accounts'?[{id:uid,label:uid}]:[row]
   let patch
   return {
     select(){return this},eq(k,v){rows=rows.filter(r=>r[k]===v);return this},
     update(x){patch=x;return this},
     maybeSingle(){return {data:rows[0]}},
     then(done){if(patch)rows.forEach(x=>Object.assign(x,patch));done({data:rows})}
   }
 }
}
// Replace network adapters only. The handler itself is loaded from the project.
import * as crypto from 'node:crypto'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
const source=readFileSync('app/api/meldingen/route.ts','utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const handlers={}
const adapter=name=>{
 if(name==='@supabase/supabase-js') return {createClient:()=>dbStub}
 if(name==='node:crypto') return crypto
 if(name==='web-push') return {}
 throw Error('Unexpected dependency '+name)
}
Function('exports','require','process',js)(handlers,adapter,{env:envStub})
const {POST}=handlers
const call=(action,body={},token=true)=>POST(new Request('https://test.invalid/api/meldingen',{method:'POST',headers:token?{authorization:'Bearer test'}:{},body:JSON.stringify({action,...body})}))
assert.equal((await call('load',{},false)).status,401)
uid='other'
assert.equal((await call('admin')).status,403)
const data={project:'job',revision:2,accepted:['a']}
assert.equal((await call('decide',data)).status,409)
assert.equal((await call('push',{on:true})).status,403)
assert.equal((await call('mail',{on:true})).status,403)
uid='owner'
assert.equal((await call('decide',{...data,revision:1})).status,409)
assert.equal((await call('decide',{...data,accepted:['x']})).status,400)
for(const [accepted,status] of [[['a'],'Aangepast'],[['a','b'],'Geaccepteerd'],[[],'Geweigerd']]){
 row.state='Open'
 assert.equal((await call('decide',{...data,accepted})).status,200)
 assert.equal(row.state,status)
 assert.equal((await call('decide',data)).status,409)
}
console.log('Route checks passed')
