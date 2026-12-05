import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * 监听元素宽度。
 * 用于分栏压缩：窗口变窄时按容器实际宽度限制面板尺寸。
 */
export function useContainerWidth<T extends HTMLElement>(): [
  RefObject<T | null>,
  number | null
] {
  const ref = useRef<T>(null)
  // null 表示尚未测量，调用方应跳过压缩
  const [width, setWidth] = useState<number | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    // 首次立即测量，避免等待下一帧前使用默认宽度
    setWidth(element.getBoundingClientRect().width)

    return () => observer.disconnect()
  }, [])

  return [ref, width]
}
