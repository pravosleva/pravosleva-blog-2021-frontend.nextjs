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
    <tr
      style={{ backgroundColor: 'transparent' }}
    >
      <td
        style={{
          ...cellStyle,
          // color: '#8b949e',
        }}
      >#{row.id}</td>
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
      <td
        style={{
          ...cellStyle,
          // color: '#8b949e',
          // fontSize: 12,
        }}
      >
        renders: {renderCount.current}
      </td>
    </tr>
  )
})

export const TradeMonitor = React.memo(() => {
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
    <div
      style={{
        fontFamily: 'sans-serif',
        padding: 16,
        background: 'linear-gradient(180deg, #2D3239 0%, #68717D 100%)',
        color: '#f0f6fc',
        borderRadius: 16,

        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <h3 style={{ marginTop: 0 }}>
        ⚡ Worker + Lazy ReactiveCollection ({totalCount.toLocaleString()} записей)
      </h3>

      {/* Панель телеметрии */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          fontSize: 13,
          color: '#8b949e',
          marginBottom: 8,
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <span>
            Активных сигналов в UI: <strong style={{ color: '#a78bfa' }}>{visibleIds.length}</strong>
          </span>
          <span>
            Найдено: <strong>{totalFiltered.toLocaleString()}</strong>
          </span>
        </div>
        <span>
          Точечный тик (1 строка): <strong style={{ color: '#f59e0b' }}>{lastTickUs} µs</strong>
        </span>
        <div
          style={{
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <span>
            Worker query (100k): <strong style={{ color: '#10b981' }}>{queryMs} ms</strong>
          </span>
          <span>
            Worker gen: <strong style={{ color: '#38bdf8' }}>{workerGenMs} ms</strong>
          </span>
        </div>
      </div>

      {/* Панель фильтров и управления */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: 13, fontWeight: 'bold' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 10px',
              borderRadius: 24,
              background: '#161b22',
              // border: '1px solid #30363d',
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
          <button
            onClick={() => service.toggleOnlyActive()}
            style={{
              border: 'none',
              padding: '8px 10px',
              borderRadius: 24,
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            {onlyActive ? '✔ Только активные' : 'Все статусы'}
          </button>
          <button
            onClick={() => service.toggleSortDir()}
            style={{
              border: 'none',
              padding: '8px 10px',
              borderRadius: 24,
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            Цена: {sortDir === 'desc' ? '↓ по убыванию' : '↑ по возрастанию'}
          </button>
          <button
            onClick={() => service.simulateLiveTickOnCurrentPage()}
            style={{
              background: '#10b981',
              border: 'none',
              padding: '8px 10px',
              borderRadius: 24,
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            ⚡ 1 тик (O(1))
          </button>
          <button
            onClick={() => setIsStreaming((v) => !v)}
            style={{
              background: isStreaming ? '#ef4444' : '#38bdf8',
              color: '#000',
              border: 'none',
              padding: '8px 10px',
              borderRadius: 24,
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            {isStreaming ? '⏹ Стоп поток (20/с)' : '▶ Поток тиков (20/с)'}
          </button>
          
        </div>
      </div>

      {/* <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 13, fontWeight: 'bold' }}>
        <button
          onClick={() => service.toggleStorm(500)}
          style={{
            background: isStormActive ? '#ef4444' : '#a855f7',
            color: '#fff',
            border: 'none',
            padding: '8px 10px',
            borderRadius: 24,
            cursor: 'pointer',
          }}
        >
          {isStormActive ? '⏹ Стоп шторм (500/с)' : '🌪 Биржевой шторм (500/с по 100k)'}
        </button>
        {isStormActive && (
          <span
            style={{
              padding: '8px 10px',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            Шторм (всего / попало в UI):{' '}
            <strong style={{ color: '#c084fc' }}>
              {stormTotalTicks.toLocaleString()} / {stormUiHits.toLocaleString()}
            </strong>
          </span>
        )}
      </div> */}

      <input
        placeholder="Фильтр по тикеру (например, NVDA-10)..."
        value={searchText}
        onChange={(e) => {
          setSearchText(e.target.value)
          service.setSearch(e.target.value)
        }}
        style={{
          padding: '8px 10px',
          borderRadius: 8,
          background: '#161b22',
          color: '#fff',
          border: '1px solid #30363d',
        }}
      />

      {/* Пагинация на уровне DI-сервиса */}
      <select
        value={pageSize}
        onChange={(e) => service.setPageSize(Number(e.target.value))}
        style={{
          padding: '8px 10px',
          background: '#161b22',
          color: '#fff',
          // border: '1px solid #FFF',
          borderRadius: 24,
        }}
      >
        {[10, 25, 50, 100].map((size) => (
          <option key={size} value={size}>
            {size} строк / стр
          </option>
        ))}
      </select>
      
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          fontSize: 13,
          flexWrap: 'wrap',
        }}
      >
        <button
          disabled={currentPage <= 1}
          onClick={() => service.setPage(1)}
          style={{ border: 'none', borderRadius: '8px', cursor: 'pointer' }}
        >
          ⏮️
        </button>
        <button
          disabled={currentPage <= 1}
          onClick={() => service.setPage(currentPage - 1)}
          style={{ border: 'none', borderRadius: '8px', cursor: 'pointer' }}
        >
          ⬅️
        </button>
        <span>
          Страница <strong>{currentPage}</strong> из <strong>{totalPages.toLocaleString()}</strong>
        </span>
        <button
          disabled={currentPage >= totalPages}
          onClick={() => service.setPage(currentPage + 1)}
          style={{ border: 'none', borderRadius: '8px', cursor: 'pointer' }}
        >
          ➡️
        </button>
        <button
          disabled={currentPage >= totalPages}
          onClick={() => service.setPage(totalPages)}
          style={{ border: 'none', borderRadius: '8px', cursor: 'pointer' }}
        >
          ⏭️
        </button>
      </div>

      {/* Компактная таблица строго по ширине контента */}
      {isLoading ? (
        <div
          style={{
            borderRadius: 8,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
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
          topOffset={isDesktop ? 50 : 40}
          fitContent={true}
        >
          <thead>
            <tr
              // style={{ borderBottom: '2px solid #30363d', color: '#8b949e', background: '#161b22' }}
              style={{ background: '#2D3239' }}
            >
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
})
