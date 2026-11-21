'use client'

import { useEffect } from 'react'

interface CapacitorGlobal {
  isNativePlatform?: () => boolean
}

export default function CapacitorBridge() {
  useEffect(() => {
    let isCapacitor = false
    try {
      const cap = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor
      isCapacitor = typeof window !== 'undefined' && Boolean(cap?.isNativePlatform?.())
    } catch {
      // ignore
    }

    if (!isCapacitor) return

    let isUnmounted = false
    let removeListener: (() => Promise<void>) | null = null

    import('@capacitor/app')
      .then(({ App }) => {
        return App.addListener('backButton', ({ canGoBack }) => {
          if (canGoBack) {
            window.history.back()
          } else {
            App.exitApp()
          }
        })
      })
      .then((handle) => {
        if (isUnmounted) {
          handle.remove().catch(() => {})
        } else {
          removeListener = () => handle.remove()
        }
      })
      .catch(() => {})

    return () => {
      isUnmounted = true
      if (removeListener) {
        removeListener().catch(() => {})
      }
    }
  }, [])

  return null
}
