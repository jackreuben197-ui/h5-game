import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const runtime: Record<string, any> = {}
runInNewContext(readFileSync(new URL('../public/h5-cc-i18n.min.js', import.meta.url), 'utf8'), runtime)
const dictionary = runtime.__H5_CC_I18N__
const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const channelUrl = moduleUrl(`
  let enabled = true;
  export const isChannelPackageHost = () => enabled;
  export const setChannel = value => { enabled = value; };
`)
const stubs: Record<string, string> = {
  '@/utils/channelPackage': channelUrl,
  '@/constants/storageKey': moduleUrl("export default { Language: 'Language' }"),
  '@/utils/localStore': moduleUrl('export const localStore = { setItem() {} }'),
  '@/utils/logger': moduleUrl('export const createLogger = () => ({ warn() {} })'),
  '@/bridge/sync': moduleUrl('export const forwardLanguageChangedToCocos = () => {}'),
}
// The proxy reads this global exactly as it reads the browser runtime.
;(globalThis as any).__H5_CC_I18N__ = dictionary
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true }
    if (context.parentURL?.endsWith('/src/i18n/index.ts') && specifier.startsWith('./')) {
      return { url: new URL(`${specifier}.ts`, context.parentURL).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { t, setLocale } = await import('../src/i18n/index.ts')
const { setChannel } = await import(channelUrl)

test('club links use the neutral currency in all four languages and preserve official templates', () => {
  const expectations = {
    cn: ['币', '币余额', '充值币'],
    zh: ['幣', '幣餘額', '充值幣'],
    en: ['Coins', 'Coins Balance', 'Deposit Coins'],
    pt: ['Moedas', 'Saldo Moedas', 'Moedas Depositado'],
  }
  for (const [locale, [coin, balance, deposit]] of Object.entries(expectations)) {
    setLocale(locale)
    setChannel(true)
    assert.equal(t('UICommon_Coin'), coin)
    assert.equal(t('UIChannelC_AllianceCoin'), coin)
    assert.equal(t('Wallet_Balance'), balance)
    assert.equal(t('Wallet_OrderAmountDeposit'), deposit)
    for (const key of ['UIChannelC_RewardLocation', 'UIChannelC_CoinRewardLocation', 'UIClubCreditLimit1', 'UIClub_UnionCoin2']) {
      assert.ok(t(key).includes(coin), `${locale}/${key}`)
    }
    // Names and unknown server text containing currency words must survive verbatim.
    const name = 'UC 联盟币 Union Coins Moedas da União'
    assert.ok(t('H5Deposit_ConfirmText', name, 123).includes(name))
    assert.equal(t(name), name)
    setChannel(false)
    assert.equal(t('UIChannelC_AllianceCoin'), 'UC')
    assert.equal(t('Wallet_Balance'), dictionary.get('Wallet_Balance'))
    assert.equal(t('UIClubCreditLimit1'), dictionary.get('UIClubCreditLimit1'))
  }
  setLocale('cn')
})

test.after(() => {
  hooks.deregister()
  delete (globalThis as any).__H5_CC_I18N__
})
