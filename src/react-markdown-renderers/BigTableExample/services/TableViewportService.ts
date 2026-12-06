import { AbstractService, ReactiveEngine, Signal, Computed } from '@pravosleva/reactive-engine'

export interface TableViewportOptions {
  withScrollButtons?: boolean
  withFloatingHeader?: boolean
  stickyFirstColumn?: boolean
  topOffset?: number
}

export class TableViewportService extends AbstractService {
  // Настройки
  public readonly withScrollButtons: Signal<boolean>
  public readonly withFloatingHeader: Signal<boolean>
  public readonly topOffset: Signal<number>

  public readonly stickyFirstColumn: Signal<boolean>
  public readonly isFirstColStuck: Computed<boolean>

  // Состояние горизонтального скролла
  public readonly canScrollLeft: Signal<boolean>
  public readonly canScrollRight: Signal<boolean>
  public readonly showControls: Computed<boolean>

  // Состояние липкой шапки (FloatingHeader)
  public readonly isHeaderFloating: Signal<boolean>
  public readonly floatingLeft: Signal<number>
  public readonly floatingWidth: Signal<number>
  public readonly colWidths: Signal<number[]>
  public readonly totalTableWidth: Computed<number>

  // DOM-ссылки
  private rootEl: HTMLDivElement | null = null
  private scrollContainerEl: HTMLDivElement | null = null
  private tableEl: HTMLTableElement | null = null
  private headerScrollEl: HTMLDivElement | null = null
  private cleanupListeners: (() => void) | null = null

  constructor(engine: ReactiveEngine) {
    super(engine)

    this.withScrollButtons = this.engine.signal(true, 'table:withScrollButtons')
    this.withFloatingHeader = this.engine.signal(false, 'table:withFloatingHeader')
    this.topOffset = this.engine.signal(0, 'table:topOffset')

    this.canScrollLeft = this.engine.signal(false, 'table:canScrollLeft')
    this.canScrollRight = this.engine.signal(false, 'table:canScrollRight')

    this.showControls = this.engine.computed(
      () =>
        this.withScrollButtons.value &&
        (this.canScrollLeft.value || this.canScrollRight.value),
      'table:showControls'
    )

    this.isHeaderFloating = this.engine.signal(false, 'table:isHeaderFloating')
    this.floatingLeft = this.engine.signal(0, 'table:floatingLeft')
    this.floatingWidth = this.engine.signal(0, 'table:floatingWidth')

    this.colWidths = this.engine.signal<number[]>([], 'table:colWidths')

    this.totalTableWidth = this.engine.computed(
      () => this.colWidths.value.reduce((sum, w) => sum + w, 0),
      'table:totalTableWidth'
    )

    this.stickyFirstColumn = this.engine.signal(false, 'table:stickyFirstColumn')

    // Подсвечиваем тень у первой колонки только когда опция включена И таблица реально прокручена вправо
    this.isFirstColStuck = this.engine.computed(
      () => this.stickyFirstColumn.value && this.canScrollLeft.value,
      'table:isFirstColStuck'
    )
  }

  public configure(opts: TableViewportOptions): void {
    this.engine.batch(() => {
      if (opts.withScrollButtons !== undefined) {
        this.withScrollButtons.value = opts.withScrollButtons
      }
      if (opts.withFloatingHeader !== undefined) {
        this.withFloatingHeader.value = opts.withFloatingHeader
      }
      if (opts.topOffset !== undefined) {
        this.topOffset.value = opts.topOffset
      }
      if (opts.stickyFirstColumn !== undefined) {
        this.stickyFirstColumn.value = opts.stickyFirstColumn
      }
    })
    this.recalculateAll()
  }

  public attachElements(els: {
    root: HTMLDivElement | null
    scrollContainer: HTMLDivElement | null
    table: HTMLTableElement | null
  }): () => void {
    this.cleanupListeners?.()

    this.rootEl = els.root
    this.scrollContainerEl = els.scrollContainer
    this.tableEl = els.table

    const scroller = this.scrollContainerEl
    if (!scroller) return () => {}

    const onContainerScroll = () => {
      this.checkScrollLimits()
      this.syncHeaderHorizontalScroll()
    }

    const onWindowScrollOrResize = () => {
      this.checkFloatingHeader()
      this.checkScrollLimits()
    }

    const resizeObserver = new ResizeObserver(() => {
      this.recalculateAll()
    })

    resizeObserver.observe(scroller)
    if (this.tableEl) resizeObserver.observe(this.tableEl)

    scroller.addEventListener('scroll', onContainerScroll, { passive: true })
    window.addEventListener('scroll', onWindowScrollOrResize, { passive: true })
    window.addEventListener('resize', onWindowScrollOrResize, { passive: true })

    this.recalculateAll()
    const timer = setTimeout(() => this.recalculateAll(), 150)

    const cleanup = () => {
      resizeObserver.disconnect()
      scroller.removeEventListener('scroll', onContainerScroll)
      window.removeEventListener('scroll', onWindowScrollOrResize)
      window.removeEventListener('resize', onWindowScrollOrResize)
      clearTimeout(timer)
    }

    this.cleanupListeners = cleanup
    return cleanup
  }

  public attachFloatingHeaderScroller(el: HTMLDivElement | null): void {
    this.headerScrollEl = el
    if (el) {
      requestAnimationFrame(() => this.syncHeaderHorizontalScroll())
    }
  }

  public recalculateAll(): void {
    this.checkScrollLimits()
    this.checkFloatingHeader()
    if (this.isHeaderFloating.value) {
      this.measureColumns()
      this.syncHeaderHorizontalScroll()
    }
  }

  public scrollByDirection(direction: 'left' | 'right'): void {
    const el = this.scrollContainerEl
    if (!el) return
    const delta = el.clientWidth * 0.7
    el.scrollTo({
      left: direction === 'left' ? el.scrollLeft - delta : el.scrollLeft + delta,
      behavior: 'smooth',
    })
  }

  public getOriginalTheadHtml(): string {
    return this.tableEl?.querySelector('thead')?.innerHTML ?? ''
  }

  private checkScrollLimits(): void {
    const el = this.scrollContainerEl
    if (!el) return

    const { scrollLeft, scrollWidth, clientWidth } = el
    const hasScroll = scrollWidth > clientWidth + 2

    this.engine.batch(() => {
      this.canScrollLeft.value = hasScroll && scrollLeft > 2
      this.canScrollRight.value = hasScroll && scrollLeft + clientWidth < scrollWidth - 6
    })
  }

  private checkFloatingHeader(): void {
    if (!this.withFloatingHeader.value || !this.rootEl || !this.tableEl || !this.scrollContainerEl) {
      this.isHeaderFloating.value = false
      return
    }

    const rootRect = this.rootEl.getBoundingClientRect()
    const scrollerRect = this.scrollContainerEl.getBoundingClientRect()
    const originalThead = this.tableEl.querySelector('thead')
    const theadHeight = originalThead ? originalThead.clientHeight : 40
    const offset = this.topOffset.value

    const shouldFloat =
      rootRect.top + offset < 0 && rootRect.bottom - theadHeight - offset > 0

    this.engine.batch(() => {
      this.isHeaderFloating.value = shouldFloat
      if (shouldFloat) {
        this.floatingLeft.value = scrollerRect.left
        this.floatingWidth.value = this.scrollContainerEl!.clientWidth
      }
    })

    if (shouldFloat) {
      this.measureColumns()
    }
  }

  private measureColumns(): void {
    if (!this.tableEl) return
    const ths = this.tableEl.querySelectorAll('thead th')
    const widths: number[] = []
    ths.forEach((th) => widths.push(th.getBoundingClientRect().width))
    this.colWidths.value = widths
  }

  private syncHeaderHorizontalScroll(): void {
    if (this.scrollContainerEl && this.headerScrollEl) {
      this.headerScrollEl.scrollLeft = this.scrollContainerEl.scrollLeft
    }
  }
}
