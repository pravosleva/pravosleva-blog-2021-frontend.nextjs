import serverTiming from 'server-timing'
import { Request as IRequest, Response as IResponse, NextFunction as INextFunction } from 'express'
import axios from 'axios'
import betterModuleAlias from 'better-module-alias'
import packageJson from './package.json'
betterModuleAlias(__dirname, packageJson._moduleAliases)

const { join } = require('path')
const isProd = process.env.NODE_ENV === 'production'
require('dotenv').config({ path: join(__dirname, isProd? './.env.production' : './.env.dev') })
import { rootSocketLogic } from '~/srv.socket-logic'
import { slugMapCacheInstance } from '~/srv.utils/cahce/slug-map/slugMap.cahe'
import clsx from 'clsx'

const next = require('next')
const { api } = require('~/srv.express-next-api')

// const { crossDeviceState } = require('~/utils/next/crossDeviceState')

// --
// Полифилл AbortSignal.any для Node.js < 20.3.0 (на stage стоит Node 16.18.0)
if (typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).any !== 'function') {
  ;(AbortSignal as any).any = function (signals: AbortSignal[]): AbortSignal {
    const controller = new AbortController()
    const onAbort = (signal: AbortSignal) => {
      if (!controller.signal.aborted) {
        controller.abort((signal as any).reason)
      }
    }
    for (const signal of signals) {
      if (!signal) continue
      if (signal.aborted) {
        onAbort(signal)
        break
      }
      signal.addEventListener('abort', () => onAbort(signal), { once: true })
    }
    return controller.signal
  }
}
// --

const isDev = process.env.NODE_ENV !== 'production'
const expressApp = require('express')()
expressApp.use(
  serverTiming({
    // Only send metrics if query parameter `debug` is set to `true`
    // enabled: (req, res) => req.query.debug === 'true',
  })
)
const server = require('http').Server(expressApp)
const io = require('socket.io')(server, {
  cors: {
    origin: [
      // NOTE: Djago dev?
      'http://localhost:8000',
      'http://localhost:8080',
      'http://localhost:5173', // NOTE: Vite dev
      'http://localhost:4173', // NOTE: Vite prod preview
      'https://test.smartprice.ru', // NOTE: SP test
      'https://smartprice.ru', // NOTE: SP prod
    ],
    // NOTE: See also https://socket.io/docs/v4/handling-cors/
    allowRequest: (req: any, callback: (e: any, isCorrect: boolean) => void) => {
      const hasOriginHeader = !!req.headers.origin
      callback({ reqHeaders: req.headers }, hasOriginHeader); // No allow requests without 'origin' header
    },
    allowedHeaders: ['my-custom-header'],
    credentials: true,
  }
})
const nextApp = next({ dev: isDev })
const nextHanlder = nextApp.getRequestHandler()
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000
// const ipDetectorMW = require('./express-tools/middlewares/ip-detector')
// const geoipLiteMW = require('./express-tools/middlewares/geoip-lite')
// const addRequestId = require('express-request-id')()
const { parse } = require('url')

const enhancedIO = rootSocketLogic(io)

// expressApp.use(addRequestId) // NOTE: New additional field req.id
// expressApp.use('*', ipDetectorMW, geoipLiteMW)
// NOTE: For example: const ip = req.clientIp; const geo = req.geo;

const state = {
  startsCounter: 0,
  errsCounter: 0,
}

nextApp
  .prepare()
  .then(() => {
    expressApp.use('/express-next-api', (req: IRequest, res: IResponse, next: INextFunction) => {
      res.startTime(
        'inject_runtime_deps',
        clsx(
          '1) slugMapCacheInstance;',
          `2) slugMap (${typeof slugMapCacheInstance.slugMapResource.data});`,
          `3) BASH_NOTES_IS_PRIVATE_PAGES_INCLUDED=${process.env.BASH_NOTES_IS_PRIVATE_PAGES_INCLUDED};`,
          `4) NOTES_IS_LOCAL_SEARCH_ENABLED=${process.env.NOTES_IS_LOCAL_SEARCH_ENABLED};`,
          `5) NOTES_IS_REMOTE_SEARCH_ENABLED=${process.env.NOTES_IS_REMOTE_SEARCH_ENABLED};`,
        )
      )
      req.slugMapCacheInstance = slugMapCacheInstance
      // NOTE: чтобы сервер не упал, если запрос придёт в первые миллисекунды до завершения initEngine()
      req.slugMap = slugMapCacheInstance.slugMapResource?.data || undefined
      req.isPrivatePagesIncluded = process.env.BASH_NOTES_IS_PRIVATE_PAGES_INCLUDED === '1'
      req.isLocalSearchEnabled = process.env.NOTES_IS_LOCAL_SEARCH_ENABLED === '1'
      req.isRemoteSearchEnabled = process.env.NOTES_IS_REMOTE_SEARCH_ENABLED === '1'
      res.endTime('inject_runtime_deps')
      next()
    })
    expressApp.use('/express-next-api', api)
    // expressApp.use('/e-api', api)

    expressApp.all('*', (req: IRequest, res: IResponse) => {
      const parsedUrl = parse(req.url, true)
      const { pathname } = parsedUrl

      // -- Special for Yandex: 
      // NOTE: Перехват для верификации Яндекса и Гугла:
      // Принудительно читаем файл из физической папки public/ на сервере 
      // и отдаем его через служебный метод serveStatic в обход роутера страниц Next.js
      if (pathname === '/yandex_700ec9d3e17fe342.html' || (pathname && pathname.startsWith('/google') && pathname.endsWith('.html'))) {
        const fileName = pathname.replace(/^\//, '')
        // NOTE: Вычисляем путь относительно __dirname скомпилированного run.js (выходим на уровень вверх)
        const filePath = join(__dirname, '..', 'public', fileName)
        res.startTime('express-verification-proxy', `Serving verification HTML from public folder for pathname=${pathname} | filePath=${filePath}`)
        console.log(`📡 [Verification MW] Папка: ${pathname} | Абсолютный путь на диске: ${filePath}`)
        res.endTime('express-verification-proxy')
        return nextApp.serveStatic(req, res, filePath)
      }
      // --

      res.startTime('express-side-info', 'INFO: Was intercepted by express')
      req.io = enhancedIO
      // req.crossDeviceState = crossDeviceState

      res.endTime('express-side-info')

      // NOTE: Перехват заголовка - Файлы отдаст сам Next.js из папки /public, 
      // но Express подмешает важнейший заголовок авторизации scope!
      if (pathname === '/service-worker.js' || pathname === '/sw.js') {
        res.setHeader('Service-Worker-Allowed', '/blog/')
      }

      // Передаем управление стандартному хендлеру Next.js
      res.startTime('express-side-info-3', `Will be intercepted by nextHanlder fro pathname=${pathname}`)
      const result = nextHanlder(req, res, parsedUrl)
      res.endTime('express-side-info-3')
      
      return result
    })

    server.listen(PORT, (err: unknown) => {
      state.startsCounter += 1

      if (err) throw err
      console.log(`> Ready on http://localhost:${PORT}`)

      const ts = new Date().getTime()
      if (!isDev) axios
        .post('http://pravosleva.pro/tg-bot-2021/notify/kanban-2021/reminder/send', {
          resultId: ts,
          chat_id: 432590698, // NOTE: Den Pol
          ts,
          eventCode: 'aux_service',
          about: `\`/frontend.nextjs@${packageJson.version}\`\n🚀 Started on TCP ${PORT} https://pravosleva.pro`,
          targetMD: `\`\`\`json\n${JSON.stringify(
            {
              NODE_ENV: process.env.NODE_ENV,
            },
            null,
            2
          )}\`\`\``,
        })
        .then((res) => res.data)
        .catch((err) => err)
    })
  })
  .catch(async (ex: unknown) => {
    state.errsCounter += 1
    console.error((ex as Error).stack)
    const ts = new Date().getTime()
    if (!isDev) await axios
      .post('http://pravosleva.pro/tg-bot-2021/notify/kanban-2021/reminder/send', {
        resultId: ts,
        chat_id: 432590698, // NOTE: Den Pol
        ts,
        eventCode: 'aux_service',
        about: `\`/frontend.nextjs@${packageJson.version}\`\n⛔ Errored`,
        targetMD: `\`\`\`json\n${(ex as Error).stack}\`\`\``,
      })
      .then((res) => res.data)
      .catch((err) => err)
    process.exit(1)
  })
