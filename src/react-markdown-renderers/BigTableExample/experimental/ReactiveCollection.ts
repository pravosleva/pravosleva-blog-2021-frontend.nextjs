// experimental/ReactiveCollection.ts
import { ReactiveEngine, Signal, Computed } from '@pravosleva/reactive-engine'

export class ReactiveCollection<
  T extends Record<K, string | number>,
  K extends keyof T = 'id' extends keyof T ? 'id' : keyof T,
> {
  private windowSignals = new Map<T[K], Signal<T>>()
  private visibleIdsSignal: Signal<T[K][]>
  public readonly visibleIds: Computed<T[K][]>

  constructor(
    private engine: ReactiveEngine,
    private keyField: K = 'id' as K
  ) {
    this.visibleIdsSignal = this.engine.signal<T[K][]>([], 'collection:visibleIds')
    this.visibleIds = this.engine.computed(() => this.visibleIdsSignal.value, 'collection:visibleIdsComputed')
  }

  /**
   * Синхронизирует только текущее видимое окно (например, 25 строк).
   * Сигналы для строк, ушедших за пределы страницы, автоматически удаляются,
   * поэтому в памяти всегда живёт не более pageSize сигналов.
   */
  public syncWindow(pageRows: T[]): void {
    this.engine.batch(() => {
      const nextIds: T[K][] = new Array(pageRows.length)
      const activeSet = new Set<T[K]>()

      for (let i = 0; i < pageRows.length; i++) {
        const row = pageRows[i]
        const id = row[this.keyField]
        nextIds[i] = id
        activeSet.add(id)

        const existing = this.windowSignals.get(id)
        if (existing) {
          existing.value = row
        } else {
          this.windowSignals.set(id, this.engine.signal(row, `row:${String(id)}`))
        }
      }

      // Освобождаем сигналы строк, которые больше не видны на экране
      for (const id of this.windowSignals.keys()) {
        if (!activeSet.has(id)) {
          this.windowSignals.delete(id)
        }
      }

      this.visibleIdsSignal.value = nextIds
    })
  }

  /** Точечное обновление одной видимой строки за O(1) */
  public patchVisibleItem(id: T[K], patch: Partial<T>): boolean {
    const sig = this.windowSignals.get(id)
    if (!sig) return false
    sig.value = { ...sig.value, ...patch }
    return true
  }

  /** Доступ к сигналу видимой строки */
  public getItemSignal(id: T[K]): Signal<T> | undefined {
    return this.windowSignals.get(id)
  }

  public get activeSignalsCount(): number {
    return this.windowSignals.size
  }
}
