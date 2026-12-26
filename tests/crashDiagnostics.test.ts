import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { ENABLE_CRASH_DIAGNOSTICS } from '../src/utils/crashDiagnosticsFlag.ts'

const calls: unknown[][] = []
const mock = 'data:text/javascript,' + encodeURIComponent(`
  export const MAX_AGE=172800000
  export const updateDelivery=async (_,cb)=>cb({})
  export function logTableEvent(...args){globalThis.__testEvents.push(args)}
`)
const enabled = 'data:text/javascript,export const ENABLE_CRASH_DIAGNOSTICS=true'
registerHooks({ resolve(spec, ctx, next) {
  const target = spec.startsWith('./crashDiagnosticsFlag') ? enabled : spec === './tableDiagnostics' ? mock : undefined
  if (target) return {shortCircuit:true,url:target}
  if (spec === './crashIO') return next(spec+'.ts',ctx)
  return next(spec,ctx)
}})
const { createCrashDiagnostics } = await import('../src/utils/crashDiagnostics.ts')
const { saveCheckpoint, recoverTable } = await import('../src/utils/tableCheckpoint.ts')
const { storeString } = await import('../src/utils/crashIO.ts')

function fixture(t: import('node:test').TestContext) {
  const target = new EventTarget()
  const controller = new AbortController()
  const storage = () => {
    const m = new Map<string,string>()
    return { getItem: (key:string)=>m.get(key) ?? null, setItem:(k:string,v:string)=>m.set(k,v),
      removeItem:(k:string)=>m.delete(k) }
  }
  calls.length = 0
  const globals = {__testEvents:calls,window:target,document:{hidden:false},localStorage:storage(),sessionStorage:storage()}
  for (const [k,v] of Object.entries(globals)) Object.defineProperty(globalThis,k,{configurable:true,value:v})
  t.after(()=>{controller.abort(); for(const k of Object.keys(globals)) Reflect.deleteProperty(globalThis,k)})
  const start = () => createCrashDiagnostics((...args)=>calls.push(args),controller.signal)
  const send = (event:string, ...values:unknown[]) => target.dispatchEvent(new CustomEvent('dx:crash',{detail:{event,values}}))
  return { start, send, target, controller }
}

test('release flag is off, probe handshake requires host and expires on abort', t=>{
  const {target, controller, start} = fixture(t)
  const ready = () => target.dispatchEvent(new Event('dx:crash-ready',{cancelable:true}))
  assert.equal(ENABLE_CRASH_DIAGNOSTICS,false)
  assert.equal(ready(),true)
  start()
  assert.equal(ready(),false)
  controller.abort()
  assert.equal(ready(),true)
})

test('reject unknown fields, retain unsupported samples, bound event volume and account for logical writes',t=>{
  const {start,send} = fixture(t)
  const session = start()
  session.account(true)
  session.enter()
  send('cr.gauge',10,11,12,13,610,2,1)
  send('cr.gauge',20,11,15,22,610,8,1)
  send('cr.audio','secret')
  send('unknown',123)
  send('cr.dxio',9,44,1,0)
  for(let i=0;i<50;i++)send('cr.prop',610,2,1,3200,0,2,0,0,11,0)
  assert.equal(calls.filter(r=>r[0]==='cr.prop').length,12)
  assert.equal(calls.find(r=>r[0]==='cr.heap')?.[1],-1)
  assert.deepEqual(session.snapshot().slice(1),[0,10,11,12,13,610,2,1,0])
  assert.throws(()=>storeString({setItem(){throw Error('quota')}} as unknown as Storage,'key','secret',1))
  session.leave()
  assert.equal(calls.find(r=>r[0]==='cr.io' && r[1]===1)?.[5],1)
  assert.equal(calls.find(r=>r[0]==='cr.io' && r[1]===9)?.[3],44)
  assert.deepEqual(session.snapshot(),[])
  assert.doesNotMatch(JSON.stringify(calls),/secret|unknown/)
})

test('checkpoint preserves old recovery order and consumes the extended record once',async t=>{
  fixture(t)
  const id='test'
  for(const extra of [[],[100,0,23,44,55,88,611,2,1,0]]) {
    calls.length=0
    saveCheckpoint(id,[...Array(20).fill(0),...extra])
    await new Promise<void>(resolve=>recoverTable(id,checking=>{if(!checking) resolve()}))
    assert.deepEqual(calls.filter(row=>row[0]!=='restart').map(row=>row[0]),
      [...(extra.length?['cr.last']:[]),'table.last','table.context','table.interrupted'])
    if(extra.length)assert.deepEqual(calls[0].slice(1),extra)
    assert.equal(sessionStorage.getItem('h5-table-active:test'),null)
  }
})
