import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript'

function simulate() {
  let clock = 1000, toast = '', reloads = 0
  const rows: Array<[string, ...number[]]> = []
  const sent: string[] = []
  const dialogs: Array<{ message: string, onConfirm: () => void }> = []
  const win: any = {
    location: { reload: () => reloads++ }, addEventListener() {},
    CocosBridge: { sendMessage: (name: string) => sent.push(name) },
  }
  const modules: Record<string, unknown> = {
    './tableDiagnostics': { logTableEvent: (event: string, ...values: number[]) => rows.push([event, ...values]) },
    '@bridge-protocol': {
      BRIDGE_ACTION: { H5_READY:'h5Ready', CC_READY:'ccReady', CC_ACK:'ccAck', H5_ACK:'h5Ack',
        ENTER_TABLE:'enterTable', ENTER_MTT:'enterMtt' }, BRIDGE_MSG_TYPE:{ H5:1 },
      createBridgeMessage: (action: string, payload: unknown, options: object) => ({ action, payload, ...options }),
      normalizeBridgeMsgType: (n: number) => n,
    },
    '@/constants/storageKey': {default:{TOKEN:'token'}},
    '@/utils/localStore': {localStore:{getItem: () => 'private-token'}},
    '@/utils/logger': {createLogger: () => ({ info() {}, debug() {}, warn() {} })},
    '@/utils/h5OnlyDev': {isH5OnlyDevMode: () => false},
    '@/components/Toast': {showGameToast: (message: string) => { toast = message }},
    '../channels/dialogChannel': {showLocalBridgeDialog: (d: typeof dialogs[number]) => dialogs.push(d)},
    '@/i18n': {t: (key: string) => key},
  }
  const load = (path: string) => {
    const source = readFileSync(new URL('../src/' + path + '.ts', import.meta.url), 'utf8')
    const code = transpileModule(source, {compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022}}).outputText
    const exports: Record<string, any> = {}
    runInNewContext(code, {window:win, navigator:{onLine:true}, document:{hidden:false}, Blob,
      Date:{now:() => clock}, performance:{now:() => clock}, exports, require:(id:string) => modules[id]})
    return exports
  }
  const scene = load('utils/sceneStartup')
  modules['@/utils/sceneStartup'] = scene
  const bridge = load('bridge/core/cocosBridgeChannel')
  return {win, bridge, rows, dialogs, sent, scene:scene.sceneStartup, advance:(ms:number) => {clock+=ms},
    toast:() => toast, reloads:() => reloads}
}

test('entry shows a waiting toast through 15s and asks to refresh only after 15s', () => {
  const t = simulate()
  t.scene.begin('ffaabbcc00112233',1)
  t.advance(15000)
  assert.equal(t.bridge.enterTable({}),null)
  assert.equal(t.toast(),'UIBridge_SceneNotReady')
  assert.equal(t.dialogs.length,0)
  t.advance(1)
  assert.equal(t.bridge.enterMtt({}),null)
  assert.equal(t.dialogs[0].message,'UIBridge_SceneLoadFail')
  assert.equal(t.reloads(),0)
  assert.deepEqual(t.sent,[])
  assert.deepEqual(t.rows.filter(r => r[0]==='scene.blocked').map(r => r.slice(1,6)),
    [[1,0,15000,1,15000],[2,1,15001,1,15001]])
  t.dialogs[0].onConfirm()
  assert.equal(t.reloads(),1)
})

test('a late acknowledgement still allows entry and is timed only once', () => {
  const t = simulate()
  t.scene.begin('123456789abcdef0',1)
  t.scene.step(5)
  t.advance(6000)
  t.bridge.enterTable({})
  assert.equal(t.toast(),'UIBridge_SceneNotReady')
  assert.equal(t.dialogs.length,0)
  t.advance(900)
  t.win.H5Bridge.onMessageRecv('ccReady',{},1)
  t.win.H5Bridge.onMessageRecv('ccAck',{},1)
  t.bridge.enterTable({})
  assert.deepEqual(t.sent,['h5Ack','h5Ready','enterTable'])
  assert.deepEqual(t.rows.filter(r => r[0]==='scene.bridge').map(r => r.slice(1,3)),[[0,0],[1,6900]])
  assert.equal(t.rows.filter(r => r[0]==='scene.blocked').length,1)
  assert.doesNotMatch(JSON.stringify(t.rows), /private-token/)
})
