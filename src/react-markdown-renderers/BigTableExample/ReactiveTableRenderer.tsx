import React, { useEffect, useMemo, useRef } from 'react'
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { useReactiveValue } from '~/utils/reactive-engine/hooks/useReactiveValue'
import { TableViewportService } from './services/TableViewportService'

export const ReactiveFloatingHeader: React.FC<{ service: TableViewportService }> = ({
  service,
}) => {
  const headerScrollRef = useRef<HTMLDivElement>(null)

  const isVisible = useReactiveValue(service.isHeaderFloating)
  const topOffset = useReactiveValue(service.topOffset)
  const left = useReactiveValue(service.floatingLeft)
  const width = useReactiveValue(service.floatingWidth)
  const colWidths = useReactiveValue(service.colWidths)
  const totalTableWidth = useReactiveValue(service.totalTableWidth)

  useEffect(() => {
    service.attachFloatingHeaderScroller(isVisible ? headerScrollRef.current : null)
  }, [isVisible, service])

  if (!isVisible) return null

  return (
    <div
      className="table-floating-header-wrapper is-visible"
      style={{
        position: 'fixed',
        top: `${topOffset}px`,
        left: `${left}px`,
        width: `${width}px`,
        zIndex: 6,
        borderLeft: '1px solid lightgray',
        borderRight: '1px solid lightgray',
        borderTop: '1px solid lightgray',
        overflow: 'hidden',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.35)',
        backgroundColor: '#161b22',
        boxSizing: 'content-box',
      }}
    >
      <div
        ref={headerScrollRef}
        style={{ width: '100%', overflowX: 'hidden', pointerEvents: 'none' }}
      >
        <table
          style={{
            tableLayout: 'fixed',
            width: totalTableWidth ? `${totalTableWidth}px` : 'auto',
            borderCollapse: 'collapse',
          }}
        >
          <colgroup>
            {colWidths.map((w, idx) => (
              <col key={idx} style={{ width: `${w}px` }} />
            ))}
          </colgroup>
          <thead dangerouslySetInnerHTML={{ __html: service.getOriginalTheadHtml() }} />
        </table>
      </div>
    </div>
  )
}

interface ReactiveTableRendererProps {
  children: React.ReactNode
  engine?: ReactiveEngine
  withScrollButtons?: boolean
  withFloatingHeader?: boolean
  stickyFirstColumn?: boolean
  topOffset?: number
  fitContent?: boolean
}

export const ReactiveTableRenderer: React.FC<ReactiveTableRendererProps> = ({
  children,
  engine: externalEngine,
  withScrollButtons = true,
  withFloatingHeader = true,
  topOffset = 0,
  fitContent = true,
}) => {
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)

  const { engine, service, isLocalEngine } = useMemo(() => {
    const eng = externalEngine ?? new ReactiveEngine()
    const srv = eng.inject(TableViewportService)
    return { engine: eng, service: srv, isLocalEngine: !externalEngine }
  }, [externalEngine])

  const showControls = useReactiveValue(service.showControls)
  const canScrollLeft = useReactiveValue(service.canScrollLeft)
  const canScrollRight = useReactiveValue(service.canScrollRight)

  const isStickyFirstCol = useReactiveValue(service.stickyFirstColumn)
  const isFirstColStuck = useReactiveValue(service.isFirstColStuck)

  useEffect(() => {
    service.configure({
      withScrollButtons,
      withFloatingHeader,
      stickyFirstColumn: isStickyFirstCol,
      topOffset,
    })
  }, [service, withScrollButtons, withFloatingHeader, isStickyFirstCol, topOffset])

  useEffect(() => {
    const detach = service.attachElements({
      root: rootRef.current,
      scrollContainer: scrollContainerRef.current,
      table: tableRef.current,
    })
    return () => {
      detach()
      // if (isLocalEngine) engine.destroy()
    }
  }, [engine, isLocalEngine, service])

  return (
    <div
      ref={rootRef}
      className="rx-table-wrapper"
      data-sticky-first={isStickyFirstCol ? 'true' : 'false'}
      data-first-stuck={isFirstColStuck ? 'true' : 'false'}
      style={{
        position: 'relative',
        width: fitContent ? 'max-content' : '100%',
        maxWidth: '100%',
      }}
    >
      <ReactiveFloatingHeader service={service} />

      <div
        ref={scrollContainerRef}
        className="rx-table-scroll-container"
        style={{
          overflowX: 'auto', overflowY: 'visible', width: '100%',
          border: '1px solid #d3d3d3',
        }}
      >
        <table
          ref={tableRef}
          style={{
            width: fitContent ? 'max-content' : '100%',
            borderCollapse: 'collapse',
            borderColor: 'gray',
            borderSpacing: 0,
            margin: 0,
          }}
        >
          {children}
        </table>
      </div>

      {showControls && (
        <div className="table-scroll-controls">
          <button
            type="button"
            className="table-scroll-btn"
            disabled={!canScrollLeft}
            onClick={() => service.scrollByDirection('left')}
          >
            ←
          </button>
          <button
            type="button"
            className="table-scroll-btn"
            disabled={!canScrollRight}
            onClick={() => service.scrollByDirection('right')}
          >
            →
          </button>
        </div>
      )}

      {isStickyFirstCol && (
        <style
          dangerouslySetInnerHTML={{
            __html: `
              .rx-table-wrapper[data-sticky-first="true"] th:first-child,
              .rx-table-wrapper[data-sticky-first="true"] td:first-child {
                position: -webkit-sticky !important;
                position: sticky !important;
                left: 0 !important;
                z-index: 3 !important;
                // background-color: #161b22 !important;
              }
              .rx-table-wrapper[data-sticky-first="true"] tbody td:first-child {
                // background-color: #0d1117 !important;
              }
              .rx-table-wrapper[data-sticky-first="true"][data-first-stuck="true"] th:first-child,
              .rx-table-wrapper[data-sticky-first="true"][data-first-stuck="true"] td:first-child {
                box-shadow: 4px 0 10px rgba(0, 0, 0, 0.6) !important;
                // border-right: 1px solid #30363d !important;
              }
            `,
          }}
        />
      )}
    </div>
  )
}
