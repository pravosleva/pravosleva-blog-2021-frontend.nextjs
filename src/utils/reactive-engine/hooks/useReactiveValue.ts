import { useCallback, useDebugValue } from 'react'
import { useSyncExternalStore } from 'use-sync-external-store/shim'
import type { Signal, Computed } from '@pravosleva/reactive-engine'

export function useReactiveValue<T>(node: Signal<T> | Computed<T>): T {
  const subscribe = useCallback(
    (onStoreChange: () => void) => node.subscribe(onStoreChange),
    [node]
  )

  const getSnapshot = useCallback(() => node.value, [node])

  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  useDebugValue(value)

  return value
}
