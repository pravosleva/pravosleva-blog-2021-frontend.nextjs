import { AbstractService } from '@pravosleva/reactive-engine'
import { ReactiveCollection } from '../experimental/ReactiveCollection'
import type { TradeRow, WorkerRequest } from '../workers/data.worker'

export class TradeMonitorService extends AbstractService {
  public readonly collection = new ReactiveCollection<TradeRow, 'id'>(this.engine, 'id')

  public readonly isLoading = this.engine.signal(true, 'trade:isLoading')
  public readonly search = this.engine.signal('', 'trade:search')
  public readonly onlyActive = this.engine.signal(true, 'trade:onlyActive')
  public readonly sortDir = this.engine.signal<'asc' | 'desc'>('desc', 'trade:sortDir')
  public readonly page = this.engine.signal(1, 'trade:page')
  public readonly pageSize = this.engine.signal(25, 'trade:pageSize')
  public readonly liveSort = this.engine.signal(true, 'trade:liveSort')

  public readonly totalCount = this.engine.signal(0, 'trade:totalCount')
  public readonly totalFiltered = this.engine.signal(0, 'trade:totalFiltered')
  public readonly totalPages = this.engine.signal(1, 'trade:totalPages')

  public readonly workerGenMs = this.engine.signal(0, 'trade:workerGenMs')
  public readonly queryMs = this.engine.signal(0, 'trade:queryMs')
  public readonly lastTickUs = this.engine.signal(0, 'trade:lastTickUs')

  public readonly isStormActive = this.engine.signal(false, 'trade:isStormActive')
  public readonly stormTotalTicks = this.engine.signal(0, 'trade:stormTotalTicks')
  public readonly stormUiHits = this.engine.signal(0, 'trade:stormUiHits')

  private worker: Worker | null = null

  private localTickCounter = 0

  // NOTE: constructor не нужен, но! Единственное правило — соблюдать порядок объявления полей сверху вниз, если одно computed-поле сразу читает другое поле.

  public attachWorker(worker: Worker): void {
    this.worker = worker
    worker.onmessage = (e) => {
      if (e.data.type === 'WINDOW_READY') {
        this.engine.batch(() => {
          this.isLoading.value = false
          this.collection.syncWindow(e.data.pageRows)
          this.totalCount.value = e.data.totalCount
          this.totalFiltered.value = e.data.totalFiltered
          this.totalPages.value = e.data.totalPages
          this.page.value = e.data.safePage
          this.queryMs.value = e.data.queryMs
          if (e.data.workerGenMs !== undefined) {
            this.workerGenMs.value = e.data.workerGenMs
          }
        })
      }

      if (e.data.type === 'STORM_BATCH') {
        const updates: Array<{ id: number; price: number; delta: number }> = e.data.updates
        const t0 = performance.now()
        let hits = 0

        this.engine.batch(() => {
          for (let i = 0; i < updates.length; i++) {
            const u = updates[i]
            // O(1): обновляем сигнал, ТОЛЬКО если тикер прямо сейчас открыт на экране
            if (this.collection.patchVisibleItem(u.id, { price: u.price, delta: u.delta })) {
              hits += 1
            }
          }
          this.stormTotalTicks.value += updates.length
          this.stormUiHits.value += hits
          if (hits > 0) {
            this.lastTickUs.value = Math.round((performance.now() - t0) * 1000)
          }
        })
        return
      }
    }
    this.post({ type: 'LOAD', count: 100_000 })
  }

  private syncPageToHistory(nextPage: number, mode: 'push' | 'replace' = 'push'): void {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (nextPage <= 1) {
      url.searchParams.delete('page')
    } else {
      url.searchParams.set('page', String(nextPage))
    }

    const currentUrl = window.location.pathname + window.location.search + window.location.hash
    const nextUrl = url.pathname + url.search + url.hash
    if (currentUrl === nextUrl) return

    if (mode === 'push') {
      window.history.pushState({ tradePage: nextPage }, '', nextUrl)
    } else {
      window.history.replaceState({ tradePage: nextPage }, '', nextUrl)
    }
  }

  /** Вызывается при нажатии аппаратной кнопки «Назад» / «Вперёд» (popstate) или при старте */
  public syncFromUrl(shouldRequestWindow = true): void {
    if (typeof window === 'undefined') return
    const raw = new URLSearchParams(window.location.search).get('page')
    const parsed = raw ? Math.max(1, Math.floor(Number(raw) || 1)) : 1
    if (this.page.value !== parsed) {
      this.page.value = parsed
      if (shouldRequestWindow) {
        this.requestWindow()
      }
    }
  }

  private post(msg: WorkerRequest): void {
    this.worker?.postMessage(msg)
  }

  private requestWindow(): void {
    this.post({
      type: 'QUERY',
      search: this.search.value,
      onlyActive: this.onlyActive.value,
      sortDir: this.sortDir.value,
      page: this.page.value,
      pageSize: this.pageSize.value,
    })
  }

  public setSearch(value: string): void {
    this.engine.batch(() => {
      this.search.value = value
      this.page.value = 1
    })
    this.requestWindow()
  }

  public toggleOnlyActive(): void {
    this.engine.batch(() => {
      this.onlyActive.value = !this.onlyActive.value
      this.page.value = 1
    })
    this.requestWindow()
  }

  public toggleSortDir(): void {
    this.engine.batch(() => {
      this.sortDir.value = this.sortDir.value === 'asc' ? 'desc' : 'asc'
      this.page.value = 1
    })
    this.requestWindow()
  }

  public setPage(nextPage: number): void {
    const clamped = Math.min(Math.max(1, nextPage), this.totalPages.value)
    if (clamped === this.page.value) return
    this.page.value = clamped
    this.syncPageToHistory(clamped, 'push')
    this.requestWindow()
  }

  public setPageSize(size: number): void {
    this.engine.batch(() => {
      this.pageSize.value = size
      this.page.value = 1
    })
    this.requestWindow()
  }

  /** Мгновенный O(1) апдейт одной видимой строки без пересчёта 100k массива */
  public simulateLiveTickOnCurrentPage(): void {
    const ids = this.collection.visibleIds.value
    if (ids.length === 0) return

    const targetId = ids[Math.floor(Math.random() * ids.length)]
    const current = this.collection.getItemSignal(targetId)?.value
    if (!current) return

    const patch: Partial<TradeRow> = {
      price: Number(Math.max(1, current.price + (Math.random() * 4 - 2)).toFixed(2)),
      delta: Number((current.delta + (Math.random() * 0.6 - 0.3)).toFixed(2)),
    }

    const t0 = performance.now()
    this.collection.patchVisibleItem(targetId, patch)
    this.lastTickUs.value = Math.round((performance.now() - t0) * 1000)

    this.post({ type: 'PATCH_ONE', id: targetId, patch })

    // Если включена авто-сортировка — раз в 10 тиков (~500 мс) запрашиваем обновлённый порядок у воркера
    this.localTickCounter += 1
    if (this.liveSort.value && this.localTickCounter % 10 === 0) {
      this.requestWindow()
    }
  }

  public toggleStorm(ticksPerSec = 500): void {
    const next = !this.isStormActive.value
    this.isStormActive.value = next
    if (next) {
      this.engine.batch(() => {
        this.stormTotalTicks.value = 0
        this.stormUiHits.value = 0
      })
    }
    this.post({
      type: 'SET_STORM',
      enabled: next,
      ticksPerSec,
      liveSort: this.liveSort.value,
    })
  }

  public toggleLiveSort(): void {
    const next = !this.liveSort.value
    this.liveSort.value = next
    this.post({ type: 'SET_LIVE_SORT', enabled: next })
  }
}
