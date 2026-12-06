import type { ReactiveEngine, Resource, Computed, Signal } from '@pravosleva/reactive-engine'
import fs from 'fs'
import path from 'path'
import { universalHttpClient } from '~/srv.utils/universalHttpClient'

// Хелпер, чтобы TypeScript при компиляции в CommonJS (tsconfig.server.json)
// не заменял нативный ESM import() на вызов require()
const dynamicImport = new Function('specifier', 'return import(specifier)') as <T>(
  specifier: string
) => Promise<T>

export interface ILocalSlugItem {
  title: string
  brief: string
  id?: string | number
  isPrivate?: boolean
  isDisabledForMainBlogPage: boolean;
  isDraft?: boolean
  createdAt?: string
  updatedAt?: string
  priority?: number
  tags?: string[]
  category?: string
  author?: string
  _id?: string | number
  bg?: { src: string; size: { w: number; h: number }; type: string }
}

export type TLocalSlugMap = Record<string, ILocalSlugItem>

declare global {
  // eslint-disable-next-line no-var
  var __slugMapCacheInstance: SlugMapCacheService | undefined
  // eslint-disable-next-line no-var
  var __slugMapCacheInterval: NodeJS.Timeout | undefined
}

class SlugMapCacheService {
  public engine!: ReactiveEngine
  public slugMapResource!: Resource<TLocalSlugMap>
  public lastUpdatedTimestamp!: Computed<number>
  private manualTouchSignal!: Signal<number>

  private constructor() {
    void this.initEngine()
  }

  public static getInstance(): SlugMapCacheService {
    if (!global.__slugMapCacheInstance) {
      global.__slugMapCacheInstance = new SlugMapCacheService()
    }
    return global.__slugMapCacheInstance
  }

  private async initEngine(): Promise<void> {
    const { ReactiveEngine, withCache } = await dynamicImport<
      typeof import('@pravosleva/reactive-engine')
    >('@pravosleva/reactive-engine')

    this.engine = new ReactiveEngine({
      logger: { isEnabled: false, instanceName: 'ServerSlugsSingletonClass' },
    })

    this.manualTouchSignal = this.engine.signal<number>(0, 'manualTouch')
    const cacheTriggerSignal = this.engine.signal<number>(0, 'cacheTrigger')
    const cacheDeps = this.engine.computed<[number]>(() => [cacheTriggerSignal.value])

    this.slugMapResource = this.engine.resource(
      withCache(
        async ([_triggerValue], _abortSignal) => {
          const isProd = process.env.NODE_ENV === 'production'
          const localFilePath = path.resolve(process.cwd(), 'public/static/local.slug-map.json')

          if (!isProd && fs.existsSync(localFilePath)) {
            console.log(
              `⚡️ [SlugMapCacheService:0] Режим DEV. Читаем локальный файл local.slug-map.json 👉 ${localFilePath}`
            )
            const raw = await fs.promises.readFile(localFilePath, 'utf8')
            return JSON.parse(raw) as TLocalSlugMap
          }

          const baseUrl =
            process.env.SRV_CODE_SAMPLES_PROXY_API_BASE_URL || 'https://pravosleva.ru'
          console.log(
            `📡 [SlugMapCacheService:0] Режим PROD. Запрашиваем local.slug-map.json по сети 👉 ${baseUrl}`
          )

          const res = await universalHttpClient.get<TLocalSlugMap>(
            `${baseUrl}/static/local.slug-map.json`
          )
          // @ts-ignore
          if (res.ok && res.response) {
            return res.response
          }

          if (fs.existsSync(localFilePath)) {
            const raw = await fs.promises.readFile(localFilePath, 'utf8')
            return JSON.parse(raw) as TLocalSlugMap
          }

          return {}
        },
        { ttl: 1 * 60 * 60 * 1000 }
      ),
      cacheDeps,
      'resource:/static/local.slug-map.json'
    )

    const validSlugData = this.engine.computed<TLocalSlugMap | null>(
      () => {
        const data = this.slugMapResource.value?.data
        return data && Object.keys(data).length > 0 ? data : null
      },
      'computed:validSlugData'
    )

    this.lastUpdatedTimestamp = this.engine.computed<number>(
      () => {
        void this.manualTouchSignal.value
        const data = validSlugData.value
        if (!data) return 0
        const now = Date.now()
        console.log(
          `✨ [SlugMapCacheService Cache-Hit] Таймстамп кэша обновлен движком: ${new Date(now).toLocaleTimeString()}`
        )
        return now
      },
      'computed:lastUpdatedTimestamp'
    )

    void this.lastUpdatedTimestamp.value

    if (global.__slugMapCacheInterval) {
      clearInterval(global.__slugMapCacheInterval)
    }

    global.__slugMapCacheInterval = setInterval(() => {
      cacheTriggerSignal.value += 1
    }, 30 * 60 * 1000)
  }

  public getMapping(): TLocalSlugMap | null {
    const state = this.slugMapResource?.value
    return state && state.data && Object.keys(state.data).length > 0 ? state.data : null
  }

  public updateTimestampDirectly(): void {
    if (this.manualTouchSignal) {
      this.manualTouchSignal.value += 1
    }
  }

  public getHumanReadableAge(): string {
    const ts = this.lastUpdatedTimestamp?.value ?? 0
    if (ts === 0) return 'never'
    const diffSec = Math.floor((Date.now() - ts) / 1000)
    if (diffSec < 60) return `${diffSec}s ago`
    const diffMin = Math.floor(diffSec / 60)
    if (diffMin < 60) return `${diffMin}m ago`
    return `${Math.floor(diffMin / 60)}h ago`
  }
}

export const slugMapCacheInstance = SlugMapCacheService.getInstance()
