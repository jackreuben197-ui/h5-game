import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const entrySource = readFileSync(
  new URL('../src/entry/cocos-h5-entry.ts', import.meta.url),
  'utf8',
)
const routerSource = readFileSync(new URL('../src/router/index.ts', import.meta.url), 'utf8')
const homeSource = readFileSync(
  new URL('../src/views/home/HomeIndexView.vue', import.meta.url),
  'utf8',
)
const classicHomeSource = readFileSync(
  new URL('../src/views/home/ClassicHomeView.vue', import.meta.url),
  'utf8',
)

test('Vue mount is not gated by before-login config or channel landing requests', () => {
  assert.doesNotMatch(entrySource, /ensureGuestGlobalConfig|preparePlatformDomains/)
  const blockingGuards = routerSource.slice(
    routerSource.indexOf('router.beforeEach'),
    routerSource.indexOf('router.afterEach'),
  )
  assert.doesNotMatch(blockingGuards, /ensureChannelDefaultClub|ensureExperienceSession/)
  assert.match(routerSource, /to\.meta\.requiresAuth && to\.name !== 'lobby'/)
  assert.match(entrySource, /mountH5App\(container\)/)
})

test('the homepage picks an async layout after the channel menu resolves', () => {
  assert.match(homeSource, /channelClubReady\.then\(\(\) => \{\s*if \(initialIsChannelPackage\) channelMenuReady\.value = true/)
  assert.match(homeSource, /channelMenuReady\.value && isVersionC\.value/)
  assert.match(homeSource, /defineAsyncComponent\(\(\) => import\('\.\/ClassicHomeView\.vue'\)\)/)
  assert.match(homeSource, /v-else-if="!isChannelPackage \|\| channelMenuReady"/)
  assert.doesNotMatch(homeSource, /useLobbyBannerImages|home-default-sections/)
  assert.match(classicHomeSource, /waitForH5FirstPaint\(\)\.then\(loadBanners\)/)
})

test('home defers session bootstrap until first paint and validates it before loading lists', () => {
  const firstPaintIndex = homeSource.indexOf('await waitForH5FirstPaint()')
  const sessionIndex = homeSource.indexOf('const sessionReady = ensureExperienceSession()')
  assert.ok(firstPaintIndex >= 0)
  assert.ok(sessionIndex > firstPaintIndex)
  assert.match(
    homeSource,
    /Promise\.allSettled\(\[\s*roomListStore\.bootstrapRoomList\(\),\s*mttListStore\.bootstrapMttList\(\),/,
  )
  assert.match(homeSource, /const listsReady = sessionReady\.then/)
  assert.doesNotMatch(homeSource, /const listsReady = initialSessionKey/)
})

test('official zones render immediately while channel lists wait for resolved data', () => {
  assert.match(classicHomeSource, /if \(!isChannelPackage\.value\) \{\s*return 'zones'/)
  assert.match(classicHomeSource, /v-else-if="showOfficialHomeSections \|\| ready"/)
  assert.match(classicHomeSource, /v-if="ready && homeContentMode === 'mtt'"/)
  assert.match(classicHomeSource, /v-else-if="ready && homeContentMode === 'poker'"/)
  assert.match(classicHomeSource, /defineAsyncComponent\(\(\) => import\('\.\/ClassicHomeZones\.vue'\)\)/)
  assert.doesNotMatch(classicHomeSource, /game_zone_poker_lg/)
})
