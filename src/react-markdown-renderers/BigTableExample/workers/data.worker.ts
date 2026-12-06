export interface TradeRow {
  id: number
  ticker: string
  sector: 'Tech' | 'Finance' | 'Energy' | 'Bio'
  price: number
  delta: number
  active: boolean
}

export type WorkerRequest =
  | { type: 'LOAD'; count: number }
  | {
      type: 'QUERY'
      search: string
      onlyActive: boolean
      sortDir: 'asc' | 'desc'
      page: number
      pageSize: number
    }
  | { type: 'PATCH_ONE'; id: number; patch: Partial<TradeRow> }
  | { type: 'SET_STORM'; enabled: boolean; ticksPerSec?: number; liveSort?: boolean }
  | { type: 'SET_LIVE_SORT'; enabled: boolean }

const TICKERS = ['NVDA', 'AAPL', 'MSFT', 'GOOG', 'AMZN', 'TSLA', 'META', 'AMD']
const SECTORS: TradeRow['sector'][] = ['Tech', 'Finance', 'Energy', 'Bio']

let allRows: TradeRow[] = []
let rowsById = new Map<number, TradeRow>()

let currentQuery = {
  search: '',
  onlyActive: true,
  sortDir: 'desc' as 'asc' | 'desc',
  page: 1,
  pageSize: 25,
}

let stormInterval: ReturnType<typeof setInterval> | null = null
let isLiveSortEnabled = false
let stormTickCounter = 0

function startStorm(ticksPerSec = 500, liveSort = false) {
  stopStorm()
  if (allRows.length === 0) return

  isLiveSortEnabled = liveSort
  stormTickCounter = 0

  const intervalMs = 50 // 20 батчей в секунду
  const batchSize = Math.max(1, Math.round((ticksPerSec * intervalMs) / 1000))

  stormInterval = setInterval(() => {
    if (allRows.length === 0) return
    const updates: Array<{ id: number; price: number; delta: number }> = new Array(batchSize)

    for (let i = 0; i < batchSize; i++) {
      const idx = Math.floor(Math.random() * allRows.length)
      const row = allRows[idx]
      const nextPrice = Number(Math.max(1, row.price + (Math.random() * 4 - 2)).toFixed(2))
      const nextDelta = Number((row.delta + (Math.random() * 0.6 - 0.3)).toFixed(2))

      row.price = nextPrice
      row.delta = nextDelta
      updates[i] = { id: row.id, price: nextPrice, delta: nextDelta }
    }

    self.postMessage({
      type: 'STORM_BATCH',
      updates,
      totalGenerated: batchSize,
    })

    // Раз в 10 батчей (~500 мс) мягко обновляем порядок сортировки на текущей странице
    stormTickCounter += 1
    if (isLiveSortEnabled && stormTickCounter % 10 === 0) {
      executeQueryAndPost()
    }
  }, intervalMs)
}

function stopStorm() {
  if (stormInterval !== null) {
    clearInterval(stormInterval)
    stormInterval = null
  }
}

function executeQueryAndPost(genMs?: number) {
  const t0 = performance.now()
  const term = currentQuery.search.trim().toLowerCase()
  const onlyActive = currentQuery.onlyActive

  const filtered: TradeRow[] = []
  for (let i = 0; i < allRows.length; i++) {
    const row = allRows[i]
    if (onlyActive && !row.active) continue
    if (term && !row.ticker.toLowerCase().includes(term)) continue
    filtered.push(row)
  }

  const mult = currentQuery.sortDir === 'asc' ? 1 : -1
  filtered.sort((a, b) => (a.price - b.price) * mult)

  const totalFiltered = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / currentQuery.pageSize))
  const safePage = Math.min(Math.max(1, currentQuery.page), totalPages)
  const start = (safePage - 1) * currentQuery.pageSize
  const pageRows = filtered.slice(start, start + currentQuery.pageSize)
  const queryMs = Number((performance.now() - t0).toFixed(2))

  self.postMessage({
    type: 'WINDOW_READY',
    pageRows,
    totalCount: allRows.length,
    totalFiltered,
    totalPages,
    safePage,
    queryMs,
    ...(genMs !== undefined ? { workerGenMs: genMs } : {}),
  })
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data

  if (msg.type === 'LOAD') {
    const t0 = performance.now()
    allRows = new Array(msg.count)
    rowsById.clear()

    for (let i = 0; i < msg.count; i++) {
      const row: TradeRow = {
        id: i + 1,
        ticker: `${TICKERS[i % TICKERS.length]}-${i + 1}`,
        sector: SECTORS[i % SECTORS.length],
        price: Number((100 + ((i * 17) % 900) + Math.random()).toFixed(2)),
        delta: Number((((i % 20) - 10) * 0.35).toFixed(2)),
        active: i % 3 !== 0,
      }
      allRows[i] = row
      rowsById.set(row.id, row)
    }

    const genMs = Number((performance.now() - t0).toFixed(1))
    executeQueryAndPost(genMs)
    return
  }

  if (msg.type === 'QUERY') {
    currentQuery = {
      search: msg.search,
      onlyActive: msg.onlyActive,
      sortDir: msg.sortDir,
      page: msg.page,
      pageSize: msg.pageSize,
    }
    executeQueryAndPost()
    return
  }

  if (msg.type === 'PATCH_ONE') {
    const target = rowsById.get(msg.id)
    if (target) {
      Object.assign(target, msg.patch)
    }
  }

  if (msg.type === 'SET_STORM') {
    if (msg.enabled) {
      startStorm(msg.ticksPerSec ?? 500, msg.liveSort ?? isLiveSortEnabled)
    } else {
      stopStorm()
    }
    return
  }

  if (msg.type === 'SET_LIVE_SORT') {
    isLiveSortEnabled = msg.enabled
    if (msg.enabled && stormInterval !== null) {
      executeQueryAndPost()
    }
    return
  }
}
