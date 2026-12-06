import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { useIsDesktop } from '~/hooks/useIsDesktop';
import { useReactiveValue } from '~/utils/reactive-engine/hooks/useReactiveValue'
import { TradeMonitorService } from './services/TradeMonitorService'
import { ReactiveTableRenderer } from './ReactiveTableRenderer'

const cellStyle: React.CSSProperties = {
  padding: '6px 14px',
  whiteSpace: 'nowrap',
}

const TradeRowView = React.memo(function TradeRowView({
  id,
  service,
}: {
  id: number
  service: TradeMonitorService
}) {
  const itemSignal = service.collection.getItemSignal(id)
  const fallbackSignal = useMemo(() => service.collection.getItemSignal(id), [id, service])
  const targetSignal = itemSignal ?? fallbackSignal

  if (!targetSignal) return null

  return <TradeRowContent itemSignal={targetSignal} />
})

const TradeRowContent = React.memo(function TradeRowContent({
  itemSignal,
}: {
  itemSignal: NonNullable<ReturnType<TradeMonitorService['collection']['getItemSignal']>>
}) {
  const row = useReactiveValue(itemSignal)
  const renderCount = useRef(0)
  renderCount.current += 1

  return (
    <tr style={{ borderBottom: '1px solid #21262d' }}>
      <td style={{ ...cellStyle, color: '#8b949e' }}>#{row.id}</td>
      <td style={cellStyle}>
        <strong>{row.ticker}</strong>
      </td>
      <td style={cellStyle}>{row.sector}</td>
      <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        ${row.price.toFixed(2)}
      </td>
      <td
        style={{
          ...cellStyle,
          textAlign: 'right',
          fontVariantNumeric: 'tabular-nums',
          color: row.delta >= 0 ? '#10b981' : '#f87171',
        }}
      >
        {row.delta >= 0 ? `+${row.delta.toFixed(2)}%` : `${row.delta.toFixed(2)}%`}
      </td>
      <td style={cellStyle}>{row.active ? '● Active' : '○ Paused'}</td>
      <td style={{ ...cellStyle, color: '#8b949e', fontSize: 12 }}>
        renders: {renderCount.current}
      </td>
    </tr>
  )
})

export function TradeMonitor() {
  const { engine, service } = useMemo(() => {
    const eng = new ReactiveEngine()
    const srv = eng.inject(TradeMonitorService)
    return { engine: eng, service: srv }
  }, [])

  const [searchText, setSearchText] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)

  // Подписки на состояние DI-сервиса
  const visibleIds = useReactiveValue(service.collection.visibleIds)
  const totalCount = useReactiveValue(service.totalCount)
  const totalFiltered = useReactiveValue(service.totalFiltered)
  const currentPage = useReactiveValue(service.page)
  const totalPages = useReactiveValue(service.totalPages)
  const pageSize = useReactiveValue(service.pageSize)
  const onlyActive = useReactiveValue(service.onlyActive)
  const sortDir = useReactiveValue(service.sortDir)

  // Телеметрия
  const workerGenMs = useReactiveValue(service.workerGenMs)
  const queryMs = useReactiveValue(service.queryMs)
  const lastTickUs = useReactiveValue(service.lastTickUs)

  const [stickyFirstCol, setStickyFirstCol] = useState(true)

  const isStormActive = useReactiveValue(service.isStormActive)
  const stormTotalTicks = useReactiveValue(service.stormTotalTicks)
  const stormUiHits = useReactiveValue(service.stormUiHits)
  const liveSort = useReactiveValue(service.liveSort)

  // Опциональный поток живых тиков (20 апдейтов/сек)
  useEffect(() => {
    if (!isStreaming) return
    const timer = setInterval(() => {
      service.simulateLiveTickOnCurrentPage()
    }, 50)
    return () => clearInterval(timer)
  }, [isStreaming, service])

  const isDesktop = useIsDesktop()

  const isLoading = useReactiveValue(service.isLoading)

  useEffect(() => {
    // 1. Восстанавливаем страницу из ?page=... при монтировании или возврате на страницу
    service.syncFromUrl(false)

    const worker = new Worker(new URL('./workers/data.worker.ts', import.meta.url), {
      type: 'module',
    })
    service.attachWorker(worker)

    // 2. Слушаем аппаратную кнопку «Назад» / «Вперёд» браузера
    const onPopState = () => {
      service.syncFromUrl(true)
    }
    window.addEventListener('popstate', onPopState)

    return () => {
      window.removeEventListener('popstate', onPopState)
      worker.terminate()
      // engine.destroy()
    }
  }, [engine, service])

  return (
    <div style={{ fontFamily: 'sans-serif', padding: 20, background: '#0d1117', color: '#f0f6fc' }}>
      <h2 style={{ marginTop: 0 }}>
        ⚡ Worker + Lazy ReactiveCollection ({totalCount.toLocaleString()} записей)
      </h2>

      {/* Панель телеметрии */}
      <div
        style={{
          display: 'flex',
          gap: 16,
          marginBottom: 16,
          fontSize: 13,
          color: '#8b949e',
          flexWrap: 'wrap',
        }}
      >
        <span>
          Worker gen: <strong style={{ color: '#38bdf8' }}>{workerGenMs} ms</strong>
        </span>
        <span>
          Worker query (100k): <strong style={{ color: '#10b981' }}>{queryMs} ms</strong>
        </span>
        <span>
          Активных сигналов в UI: <strong style={{ color: '#a78bfa' }}>{visibleIds.length}</strong>
        </span>
        <span>
          Точечный тик (1 строка): <strong style={{ color: '#f59e0b' }}>{lastTickUs} µs</strong>
        </span>
        <span>
          Найдено: <strong>{totalFiltered.toLocaleString()}</strong>
        </span>
        {/* <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 6,
            background: '#161b22',
            border: '1px solid #30363d',
            fontSize: 13,
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={stickyFirstCol}
            onChange={(e) => setStickyFirstCol(e.target.checked)}
          />
          Закрепить 1-ю колонку (sticky)
        </label> */}
      </div>

      {/* Панель фильтров и управления */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <input
          placeholder="Фильтр по тикеру (например, NVDA-10)..."
          value={searchText}
          onChange={(e) => {
            setSearchText(e.target.value)
            service.setSearch(e.target.value)
          }}
          style={{
            padding: '6px 10px',
            borderRadius: 6,
            background: '#161b22',
            color: '#fff',
            border: '1px solid #30363d',
          }}
        />
        <button
          onClick={() => service.toggleStorm(500)}
          style={{
            background: isStormActive ? '#ef4444' : '#a855f7',
            color: '#fff',
            fontWeight: 700,
            border: 'none',
            borderRadius: 6,
            padding: '6px 12px',
            cursor: 'pointer',
          }}
        >
          {isStormActive ? '⏹ Стоп шторм (500/с)' : '🌪 Биржевой шторм (500/с по 100k)'}
        </button>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 6,
            background: '#161b22',
            border: '1px solid #30363d',
            fontSize: 13,
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={liveSort}
            onChange={() => service.toggleLiveSort()}
          />
          Авто-сортировка в потоке (500 мс)
        </label>
        <button onClick={() => service.toggleOnlyActive()}>
          {onlyActive ? '✔ Только активные' : 'Все статусы'}
        </button>
        <button onClick={() => service.toggleSortDir()}>
          Цена: {sortDir === 'desc' ? '↓ по убыванию' : '↑ по возрастанию'}
        </button>
        <button
          onClick={() => service.simulateLiveTickOnCurrentPage()}
          style={{ background: '#10b981', color: '#000', fontWeight: 700, border: 'none', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}
        >
          ⚡ 1 тик (O(1))
        </button>
        <button
          onClick={() => setIsStreaming((v) => !v)}
          style={{
            background: isStreaming ? '#ef4444' : '#38bdf8',
            color: '#000',
            fontWeight: 700,
            border: 'none',
            borderRadius: 6,
            padding: '6px 12px',
            cursor: 'pointer',
          }}
        >
          {isStreaming ? '⏹ Стоп поток (20/с)' : '▶ Поток тиков (20/с)'}
        </button>
        {isStormActive && (
          <span>
            Шторм (всего / попало в UI):{' '}
            <strong style={{ color: '#c084fc' }}>
              {stormTotalTicks.toLocaleString()} / {stormUiHits.toLocaleString()}
            </strong>
          </span>
        )}
      </div>

      {/* Пагинация на уровне DI-сервиса */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginBottom: 14,
          fontSize: 13,
          flexWrap: 'wrap',
        }}
      >
        <button disabled={currentPage <= 1} onClick={() => service.setPage(1)}>
          ⏮ В начало
        </button>
        <button disabled={currentPage <= 1} onClick={() => service.setPage(currentPage - 1)}>
          ← Назад
        </button>
        <span>
          Страница <strong>{currentPage}</strong> из <strong>{totalPages.toLocaleString()}</strong>
        </span>
        <button disabled={currentPage >= totalPages} onClick={() => service.setPage(currentPage + 1)}>
          Вперёд →
        </button>
        <button disabled={currentPage >= totalPages} onClick={() => service.setPage(totalPages)}>
          В конец ⏭
        </button>

        <select
          value={pageSize}
          onChange={(e) => service.setPageSize(Number(e.target.value))}
          style={{
            padding: '4px 8px',
            background: '#161b22',
            color: '#fff',
            border: '1px solid #30363d',
            borderRadius: 4,
          }}
        >
          {[10, 25, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size} строк / стр
            </option>
          ))}
        </select>
      </div>

      {/* Компактная таблица строго по ширине контента */}
      {isLoading ? (
        <div
          style={{
            padding: '24px 20px',
            borderRadius: 8,
            background: '#161b22',
            border: '1px solid #30363d',
            color: '#8b949e',
            fontSize: 14,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>⏳</span>
          <span>Инициализация Web Worker и генерация 100 000 записей...</span>
        </div>
      ) : (
        <ReactiveTableRenderer
          engine={engine}
          withFloatingHeader={true}
          withScrollButtons={true}
          // stickyFirstColumn={stickyFirstCol}
          topOffset={isDesktop ? 50 : 40}
          fitContent={true}
        >
          <thead>
            <tr style={{ borderBottom: '2px solid #30363d', color: '#8b949e', background: '#161b22' }}>
              <th style={cellStyle}>ID</th>
              <th style={cellStyle}>Ticker</th>
              <th style={cellStyle}>Sector</th>
              <th style={{ ...cellStyle, textAlign: 'right' }}>Price</th>
              <th style={{ ...cellStyle, textAlign: 'right' }}>Delta</th>
              <th style={cellStyle}>Status</th>
              <th style={cellStyle}>DOM Render</th>
            </tr>
          </thead>
          <tbody>
            {visibleIds.map((id) => (
              <TradeRowView key={id} id={id} service={service} />
            ))}
          </tbody>
        </ReactiveTableRenderer>
      )}
    </div>
  )
}
