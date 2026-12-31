import { defineConfig, loadEnv, type Plugin } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import { extname, join, resolve } from 'node:path'
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import vue from '@vitejs/plugin-vue'
import legacy from '@vitejs/plugin-legacy'
import Components from 'unplugin-vue-components/vite'
import { VantResolver } from '@vant/auto-import-resolver'
import { TEMPORARY_ENTRY_URL } from './src/utils/entryLocation.ts'

// 注入 @silenthill/agreement-web 的 UMD bundle (holdem-pb.js) 到 index.html，
// 并在 dev / build 两种模式下从 node_modules 解析文件。
//
// 协议层 import { Code, ServerMessageXxx } from '@silenthill/agreement-web' 走的是
// dist/proxy.js（28 KB，惰性 getter 转去读 window.HoldemPB）；实际 pb 类实现在
// holdem-pb.js（~3.7 MB raw）里，由本插件以独立 <script> 形式加载到 window.HoldemPB。
//
// 设计参考：服务端 README 的「UMD bundle + proxy layer」模式。
function holdemPbInjectPlugin(): Plugin {
  const PKG_FILE = '@silenthill/agreement-web/dist/holdem-pb.js'
  const VIRTUAL_PATH = '/libs/holdem-pb.js'
  const PUBLIC_PATH = './libs/holdem-pb.js'
  let resolvedFile = ''
  let runtimeVersion = ''

  return {
    name: 'holdem-pb-inject',
    configResolved() {
      // 用 import.meta.resolve 这种新 API 不通用；直接拼 node_modules 路径稳。
      resolvedFile = fileURLToPath(new URL(`./node_modules/${PKG_FILE}`, import.meta.url))
      runtimeVersion = createHash('sha256')
        .update(readFileSync(resolvedFile))
        .digest('hex')
        .slice(0, 12)
    },
    // dev：拦截 /libs/holdem-pb.js，直接从 node_modules 流回
    configureServer(server) {
      server.middlewares.use(VIRTUAL_PATH, (_req, res) => {
        try {
          const buf = readFileSync(resolvedFile)
          res.setHeader('Content-Type', 'application/javascript')
          res.setHeader('Cache-Control', 'no-store')
          res.end(buf)
        } catch (e) {
          res.statusCode = 500
          res.end(`/* holdem-pb-inject: cannot read ${resolvedFile}: ${String(e)} */`)
        }
      })
    },
    // build：把 holdem-pb.js 当 asset 发出去
    generateBundle() {
      const source = readFileSync(resolvedFile)
      this.emitFile({
        type: 'asset',
        fileName: 'libs/holdem-pb.js',
        source,
      })
    },
    // dev + build：把 <script> 插到 index.html 的 <head> 末尾，保证早于 type=module 主入口
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const src = `${PUBLIC_PATH}?v=${runtimeVersion}`
        const scriptSrc = /(src=["'])\.\/libs\/holdem-pb\.js(?:\?[^"']*)?(["'])/
        // 内容更新后换 URL，避免新业务代码仍加载浏览器缓存的旧 protobuf。
        if (scriptSrc.test(html)) return html.replace(scriptSrc, `$1${src}$2`)
        const tag = `<script src="${src}" charset="utf-8"></script>`
        return html.replace('</head>', `    ${tag}\n  </head>`)
      },
    },
  }
}

interface WebpackLikeStatsModule {
  id: string
  identifier: string
  name: string
  size: number
  chunks: string[]
  depth: number
}

interface WebpackLikeStatsChunk {
  id: string
  modules: WebpackLikeStatsModule[]
}

interface WebpackLikeStatsAsset {
  name: string
  size: number
  chunks: string[]
  type: 'asset'
  info: {
    javascriptModule: boolean
  }
}

// 为 webpack-bundle-analyzer 生成兼容的 stats.json。
// 该插件只收集 JS chunk 与其模块大小映射，满足体积可视化所需最小字段。
function webpackBundleStatsPlugin(): Plugin {
  return {
    name: 'webpack-bundle-stats',
    apply: 'build',
    generateBundle(_, bundle) {
      const chunks: WebpackLikeStatsChunk[] = []
      const assets: WebpackLikeStatsAsset[] = []
      const entrypointAssets = new Set<string>()

      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') {
          continue
        }

        const chunkId = output.fileName
        const chunkModules: WebpackLikeStatsModule[] = Object.entries(output.modules).map(
          ([moduleId, renderedModule]) => ({
            id: moduleId,
            identifier: moduleId,
            name: moduleId,
            size: renderedModule.renderedLength || 0,
            chunks: [chunkId],
            depth: 1,
          }),
        )

        chunks.push({
          id: chunkId,
          modules: chunkModules,
        })

        assets.push({
          name: output.fileName,
          size: Buffer.byteLength(output.code || '', 'utf-8'),
          chunks: [chunkId],
          type: 'asset',
          info: {
            javascriptModule: true,
          },
        })

        if (output.isEntry) {
          entrypointAssets.add(output.fileName)
        }
      }

      const entrypointNames =
        entrypointAssets.size > 0 ? [...entrypointAssets] : assets.map((a) => a.name)

      const stats = {
        assets,
        chunks,
        entrypoints: {
          app: {
            name: 'app',
            assets: entrypointNames.map((name) => ({ name })),
          },
        },
      }

      this.emitFile({
        type: 'asset',
        fileName: 'stats.json',
        source: JSON.stringify(stats, null, 2),
      })
    },
  }
}

// 统一解析布尔环境变量，兼容 true/1/yes/on 等写法。
function toBoolean(value: string | undefined): boolean {
  return ['true', '1', 'yes', 'on'].includes((value || '').toLowerCase())
}

// 公开信息白名单。依赖中可能包含私有仓库地址，不能把包清单注入客户端。
function readAppPkgInfo(): { version: string } {
  const packageJsonPath = fileURLToPath(new URL('./package.json', import.meta.url))
  const { version } = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as { version?: unknown }
  return { version: typeof version === 'string' && version ? version : '0.0.0' }
}

// 仅重命名构建副本，保留开发环境和其他客户端共用的语言包接口。
function publicLocalesPlugin(): Plugin {
  const runtime = 'h5-cc-i18n.min.js'
  const publicName = 'locales.min.js'
  return {
    name: 'public-locales',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('./' + runtime, './' + publicName)
    },
    writeBundle({ dir }, bundle) {
      // legacy 和 modern 分别输出，只处理生成入口的那一轮。
      if (!dir || !bundle['index.html']) return
      if (resolve(dir) === resolve('public')) throw new Error('语言包输出目录不能是 public')
      const path = join(dir, runtime)
      const code = readFileSync(path, 'utf8').replaceAll('i18n/h5-cc-i18n.', 'i18n/locale.')
      const localeDir = join(dir, 'i18n')
      for (const file of readdirSync(localeDir)) {
        if (!file.startsWith('h5-cc-i18n.')) continue
        const name = file.replace('h5-cc-i18n.', 'locale.')
        if (!code.includes('i18n/' + name)) throw new Error('语言包清单与文件不一致 ' + name)
        renameSync(join(localeDir, file), join(localeDir, name))
      }
      writeFileSync(path, code)
      renameSync(path, join(dir, publicName))
    },
  }
}

// https://vite.dev/config/
// bridge 协议来源开关：决定 `@bridge-protocol` 解析到哪份代码。
//   pokerqueen（默认）：本地 src/bridge/protocol/，兼容旧 cocos 项目
//   h5-cc-game        ：@silenthill/h5-cc-bridge npm 包，与 h5-cc-game 共用同一份协议
type BridgeTarget = 'pokerqueen' | 'h5-cc-game'
function resolveBridgeTarget(raw: string | undefined): BridgeTarget {
  return raw === 'h5-cc-game' ? 'h5-cc-game' : 'pokerqueen'
}

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const bridgeTarget = resolveBridgeTarget(env.VITE_BRIDGE_TARGET)
  const proxyTarget = env.VITE_PROXY_TARGET || 'https://preview.trackyourchoice.com'
  const proxyImTarget = env.VITE_PROXY_IM_TARGET || 'https://test-impubnub.awanptest.com'
  const enableSourceMap = env.VITE_BUILD_SOURCEMAP === 'true'
  const enableDropConsole = toBoolean(env.VITE_DROP_CONSOLE)
  const enableBundleAnalyze = toBoolean(env.VITE_BUNDLE_ANALYZE) || mode === 'analyze'
  const isBuild = command === 'build'
  const appPkgInfo = readAppPkgInfo()
  const appInfo = {
    pkg: appPkgInfo,
    lastBuildTime: new Date().toISOString(),
  }

  return {
    base: './',
    // 纯 H5 模式单独缓存，避免与 Cocos 联调的依赖预构建互相覆盖。
    cacheDir: mode === 'h5' ? 'node_modules/.vite-h5' : undefined,
    define: {
      // 仅开发服务器启用。所有 build 均静态移除调试面板，包括自定义 mode。
      __H5_DEV_CONSOLE__: command === 'serve' && !isPreview,
      // 诊断日志和版本展示只需要版本号与构建时间。
      __APP_INFO__: JSON.stringify(appInfo),
    },
    plugins: [
      publicLocalesPlugin(),
      holdemPbInjectPlugin(),
      vue(),
      Components({
        dts: true,
        resolvers: [VantResolver()],
      }),
      legacy({
        // Keep compatibility for older Android/iOS WebView environments.
        targets: ['defaults', 'Android >= 7', 'iOS >= 12'],
        modernPolyfills: true,
      }),
      ...(enableBundleAnalyze ? [webpackBundleStatsPlugin()] : []),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // bridge 协议来源（受 VITE_BRIDGE_TARGET 控制）：
        //   pokerqueen  → 项目内 src/bridge/protocol，旧 cocos 项目用
        //   h5-cc-game  → npm 包 @silenthill/h5-cc-bridge 的 h5-side 入口（含 envelope 运行时）
        '@bridge-protocol':
          bridgeTarget === 'h5-cc-game'
            ? '@silenthill/h5-cc-bridge/h5-side'
            : fileURLToPath(new URL('./src/bridge/protocol', import.meta.url)),
        '@silenthill/h5-cc-i18n': fileURLToPath(new URL('./src/shims/h5-cc-i18n.ts', import.meta.url)),
      },
    },
    server: {
      allowedHosts: [
        'h5.com',
        '.h5.com',
        // 本地复现渠道包时把线上前端域名指到 127.0.0.1（API 仍走 /api 代理到真实后端）。
        '.trackyourchoice.com',
        // Telegram Mini App 只能加载公网 https，本地调试走隧道。
        '.trycloudflare.com',
        '.ngrok-free.app',
        '.ngrok.app',
      ],
      port: 5173,
      proxy: {
        '/open': { target: proxyTarget, changeOrigin: true },
        '/api/imoss': {
          target: proxyImTarget,
          changeOrigin: true,
          secure: false,
        },
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', (proxyReq, req) => {
              // 官网配置根据 Origin 匹配主域名，与前端临时入口保持一致。
              if (
                TEMPORARY_ENTRY_URL &&
                req.url?.split('?')[0] === '/api/config/before/login/config'
              ) {
                proxyReq.setHeader('Origin', new URL(TEMPORARY_ENTRY_URL).origin)
              }
            })
          },
          // 本地 WS 通过 /api/channel/ 接入测试服，避免测试服拒绝 localhost Origin。
          ws: true,
          rewriteWsOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      // 默认不输出 source map，避免 dist 体积膨胀；需要排查线上问题时再通过环境变量开启。
      sourcemap: enableSourceMap,
      // 仅在生产构建且配置了 VITE_DROP_CONSOLE 时切换到 terser，执行 drop_console。
      // 其他场景保持 Vite 默认压缩器，避免额外依赖要求。
      minify: isBuild && enableDropConsole ? 'terser' : undefined,
      terserOptions: {
        compress: {
          keep_infinity: true,
          drop_console: isBuild && enableDropConsole,
        },
      },
      // 保持 css 拆分，避免所有样式打进一个大文件。
      cssCodeSplit: true,
      // 关掉 CSS minify：@vitejs/plugin-legacy 会把 cssTarget 压到 chrome61 之类
      // 的老目标，esbuild 据此把 backdrop-filter、inset、::before 等现代 CSS
      // 直接降级/删掉（Chromium 不认 -webkit-backdrop-filter，毛玻璃失效）。
      // 试过 config / configResolved 强行覆盖 cssTarget 都没拦住 legacy，
      // 直接关掉 CSS minify 是最稳的兜底——体积影响很小。
      cssMinify: false,
      rollupOptions: {
        output: {
          // 三方依赖采用稳定分组，避免按包名切分造成过多小文件请求。
          manualChunks: (id) => {
            const normalizedId = id.replace(/\\/g, '/')

            // @silenthill/agreement-web 的 proxy.js（~28 KB）单独 chunk；
            // 真正的 pb runtime (holdem-pb.js, ~3.7 MB) 由 holdemPbInjectPlugin
            // 以独立 <script> 加载到 window.HoldemPB，不进 Vite bundle。
            if (normalizedId.includes('/@silenthill/agreement-web/')) {
              return 'pb-holdem-proxy'
            }

            if (!normalizedId.includes('/node_modules/')) {
              return
            }

            if (
              normalizedId.includes('/vue/') ||
              normalizedId.includes('/@vue/') ||
              normalizedId.includes('/vue-router/') ||
              normalizedId.includes('/pinia/')
            ) {
              return 'vendor-vue-core'
            }

            if (normalizedId.includes('/vant/') || normalizedId.includes('/@vant/')) {
              return 'vendor-vant'
            }

            if (
              normalizedId.includes('/axios/') ||
              normalizedId.includes('/dayjs/') ||
              normalizedId.includes('/js-md5/')
            ) {
              return 'vendor-utils'
            }

            // 这些依赖只在少数业务页面使用，必须保持独立分包；否则 catch-all
            // vendor 会让首页也预加载海报导出和二维码 runtime。
            if (normalizedId.includes('/html2canvas/')) {
              return 'vendor-html2canvas'
            }

            if (normalizedId.includes('/qrcode/') || normalizedId.includes('/dijkstrajs/')) {
              return 'vendor-qrcode'
            }

            return 'vendor-misc'
          },
          // JS 入口文件统一输出到 assets/js。
          entryFileNames: 'assets/js/[name]-[hash].js',
          // JS 动态分包统一输出到 assets/js。
          chunkFileNames: 'assets/js/[name]-[hash].js',
          // 静态资源按类型分类到不同目录，方便定位与排查。
          assetFileNames: (assetInfo) => {
            const fileName = assetInfo.names?.[0] ?? assetInfo.originalFileNames?.[0] ?? ''
            const ext = extname(fileName).toLowerCase()

            if (ext === '.css') {
              return 'assets/css/[name]-[hash][extname]'
            }

            if (['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.ico'].includes(ext)) {
              return 'assets/images/[name]-[hash][extname]'
            }

            if (['.woff', '.woff2', '.ttf', '.otf', '.eot'].includes(ext)) {
              return 'assets/fonts/[name]-[hash][extname]'
            }

            if (['.mp4', '.webm', '.ogg', '.mp3', '.wav', '.flac', '.aac'].includes(ext)) {
              return 'assets/media/[name]-[hash][extname]'
            }

            return 'assets/misc/[name]-[hash][extname]'
          },
        },
      },
    },
  }
})
