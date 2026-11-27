import { useEffect, useRef, useState, type JSX, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  CameraOutlined,
  TagsOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  UserOutlined
} from '@ant-design/icons'
import type { LoreEntity, LoreIconKey, LoreType } from '../../../utils/lore'
import { buildLoreMatchTerms, type LoreMatchTerm } from '../utils/loreSearch'
import { loadLoreAvatar } from '../utils/loreAvatar'

/** 正文中命中的设定名称及其 DOM 范围 */
interface MentionMatch {
  range: Range
  entity: LoreEntity
}

/** 自动完成候选 */
interface Suggestion {
  entity: LoreEntity
  score: number
}

/** 自动完成弹层状态 */
interface PopupState {
  items: Suggestion[]
  left: number
  top: number
  activeIndex: number
}

/** 悬停卡片状态 */
interface HoverState {
  entity: LoreEntity
  left: number
  top: number
}

interface LoreWritingAssistProps {
  /** 编辑器外层容器，用于查找 contenteditable 根节点 */
  containerRef: RefObject<HTMLDivElement | null>
  entities: LoreEntity[]
  types: LoreType[]
  /** 当前工作区根路径：用于解析头像等相对路径 */
  workspacePath: string
  /** 是否开启名称高亮与悬停卡片 */
  highlightEnabled: boolean
  /** 是否开启名称自动完成 */
  autocompleteEnabled: boolean
}

/** CSS Custom Highlight API 的最小类型定义（不同 TS 版本支持程度不同） */
interface HighlightLike {
  add(range: Range): void
}

type HighlightConstructor = new () => HighlightLike

interface HighlightRegistryLike {
  set(name: string, highlight: HighlightLike): void
  delete(name: string): boolean
}

/** 类型颜色兜底值 */
const FALLBACK_COLOR = '#1890ff'

/** 类型图标映射：无头像时在悬停卡片中显示 */
const TYPE_ICONS: Record<LoreIconKey, JSX.Element> = {
  user: <UserOutlined />,
  camera: <CameraOutlined />,
  tool: <ToolOutlined />,
  thunderbolt: <ThunderboltOutlined />,
  team: <TeamOutlined />,
  tag: <TagsOutlined />
}

/** 判断字符是否属于英文/数字单词字符，用于避免英文误匹配 */
function isWordChar(char: string | undefined): boolean {
  return !!char && /[A-Za-z0-9_]/.test(char)
}

/** 校验并规范化颜色，避免把任意字符串写进样式 */
function normalizeColor(value: string | undefined, fallback: string): string {
  if (value && /^#[0-9a-fA-F]{3,8}$/.test(value)) return value.toLowerCase()
  return fallback
}

/**
 * 写作辅助层：负责设定名称着色、悬停卡片和自动完成。
 * 不修改编辑器内容结构，高亮通过 CSS Custom Highlight API 实现。
 */
export const LoreWritingAssist = (props: LoreWritingAssistProps): JSX.Element | null => {
  const { containerRef, entities, types, highlightEnabled, autocompleteEnabled, workspacePath } = props

  const [hover, setHover] = useState<HoverState | null>(null)
  const [popup, setPopup] = useState<PopupState | null>(null)
  // 悬停卡片头像地址：异步加载，失败时回退为类型图标
  const [hoverAvatar, setHoverAvatar] = useState<string | null>(null)

  // 事件处理器需要读取最新的弹层状态，使用 ref 同步
  const popupRef = useRef<PopupState | null>(null)
  popupRef.current = popup
  const activeIndexRef = useRef(0)
  const suggestionsRef = useRef<Suggestion[]>([])
  const pendingRangeRef = useRef<Range | null>(null)
  const applySuggestionRef = useRef<(entity: LoreEntity) => void>(() => {})
  const popupElementRef = useRef<HTMLDivElement | null>(null)
  // 每个编辑器实例使用独立的高亮名称，避免多个小说标签页互相清除高亮
  const instanceIdRef = useRef(Math.random().toString(36).substring(2, 8))

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    // 类型与颜色映射
    const typeMap = new Map(types.map((type) => [type.key, type]))
    const getEntityColor = (entity: LoreEntity): string => {
      const fallback = typeMap.get(entity.type)?.color ?? FALLBACK_COLOR
      return normalizeColor(entity.color, normalizeColor(fallback, FALLBACK_COLOR))
    }

    // 高亮匹配词：名称 + 别名，按长度降序，长名称优先
    interface HighlightTerm {
      text: string
      lower: string
      entity: LoreEntity
    }

    const highlightTerms: HighlightTerm[] = []
    for (const entity of entities) {
      for (const text of [entity.name, ...entity.aliases]) {
        if (!text) continue
        highlightTerms.push({ text, lower: text.toLowerCase(), entity })
      }
    }
    highlightTerms.sort((a, b) => b.text.length - a.text.length)

    // 按首字符分组，避免每个位置都遍历全部设定
    const termsByFirstChar = new Map<string, HighlightTerm[]>()
    for (const term of highlightTerms) {
      const key = term.lower[0]
      if (!key) continue
      const list = termsByFirstChar.get(key) ?? []
      list.push(term)
      termsByFirstChar.set(key, list)
    }

    // 自动完成匹配词：每个条目预先展开名称/别名/拼音/首字母
    interface SuggestionEntry {
      entity: LoreEntity
      terms: LoreMatchTerm[]
    }
    const suggestionEntries: SuggestionEntry[] = entities
      .filter((entity) => entity.name.trim().length > 0)
      .map((entity) => ({ entity, terms: buildLoreMatchTerms(entity) }))

    let editorRoot: HTMLElement | null = null
    let currentMatches: MentionMatch[] = []
    let isComposing = false
    let rebuildTimer: number | null = null
    let retryObserver: MutationObserver | null = null
    let contentObserver: MutationObserver | null = null
    let detectFrame: number | null = null
    let hoverFrame: number | null = null
    let lastMouseX = 0
    let lastMouseY = 0
    let styleElement: HTMLStyleElement | null = null
    const appliedHighlightNames = new Set<string>()
    // 选中候选插入后，跳过由这次插入触发的自动完成检测，避免弹层立刻再次出现
    let suppressNextDetect = false

    // region 高亮
    const registry = (CSS as unknown as { highlights?: HighlightRegistryLike }).highlights
    const HighlightCtor = (window as unknown as { Highlight?: HighlightConstructor }).Highlight

    /** 清除本组件注册的高亮和动态样式 */
    const clearHighlights = (): void => {
      if (registry) {
        for (const name of appliedHighlightNames) {
          registry.delete(name)
        }
      }
      appliedHighlightNames.clear()
      if (styleElement) {
        styleElement.remove()
        styleElement = null
      }
    }

    /** 把匹配范围按颜色分组注册为 CSS 高亮 */
    const applyHighlights = (matches: MentionMatch[]): void => {
      clearHighlights()
      if (!registry || !HighlightCtor || matches.length === 0) return

      const groups = new Map<string, Range[]>()
      for (const match of matches) {
        const color = getEntityColor(match.entity)
        const ranges = groups.get(color) ?? []
        ranges.push(match.range)
        groups.set(color, ranges)
      }

      styleElement = document.createElement('style')
      styleElement.dataset.loreHighlights = 'true'
      const rules: string[] = []

      for (const [color, ranges] of groups) {
        const name = `lore-hl-${instanceIdRef.current}-${color.replace('#', '')}`
        const highlight = new HighlightCtor()
        for (const range of ranges) highlight.add(range)
        registry.set(name, highlight)
        appliedHighlightNames.add(name)
        rules.push(
          `::highlight(${name}) { color: ${color}; text-decoration: underline dotted; text-decoration-color: ${color}; }`
        )
      }

      styleElement.textContent = rules.join('\n')
      document.head.appendChild(styleElement)
    }

    /** 扫描编辑器文本节点，生成设定名称匹配范围（跳过代码/链接） */
    const collectMatches = (root: HTMLElement): MentionMatch[] => {
      const matches: MentionMatch[] = []
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node): number {
          if (!node.nodeValue?.trim()) return NodeFilter.FILTER_REJECT
          let element = node.parentElement
          while (element && element !== root) {
            const tag = element.tagName
            if (
              tag === 'CODE' ||
              tag === 'PRE' ||
              tag === 'A' ||
              tag === 'SCRIPT' ||
              tag === 'STYLE' ||
              element.getAttribute('contenteditable') === 'false'
            ) {
              return NodeFilter.FILTER_REJECT
            }
            element = element.parentElement
          }
          return NodeFilter.FILTER_ACCEPT
        }
      })

      let node = walker.nextNode()
      while (node) {
        const text = node.nodeValue ?? ''
        const lower = text.toLowerCase()
        let index = 0

        while (index < text.length) {
          const candidates = termsByFirstChar.get(lower[index])
          if (!candidates) {
            index += 1
            continue
          }

          let matched: HighlightTerm | null = null
          for (const term of candidates) {
            if (!lower.startsWith(term.lower, index)) continue
            // 英文/数字需要检查词边界，避免 Ann 命中 Anna
            if (/[A-Za-z0-9]/.test(term.text[0]) && isWordChar(text[index - 1])) continue
            if (
              /[A-Za-z0-9]/.test(term.text[term.text.length - 1]) &&
              isWordChar(text[index + term.text.length])
            ) {
              continue
            }
            matched = term
            break
          }

          if (matched) {
            const range = document.createRange()
            range.setStart(node, index)
            range.setEnd(node, index + matched.text.length)
            matches.push({ range, entity: matched.entity })
            index += matched.text.length
          } else {
            index += 1
          }
        }

        node = walker.nextNode()
      }

      return matches
    }

    /** 重建高亮；未开启时只清空 */
    const rebuild = (): void => {
      if (!editorRoot) return
      if (!highlightEnabled) {
        currentMatches = []
        clearHighlights()
        return
      }
      currentMatches = collectMatches(editorRoot)
      applyHighlights(currentMatches)
    }

    const scheduleRebuild = (delay = 180): void => {
      if (rebuildTimer !== null) window.clearTimeout(rebuildTimer)
      rebuildTimer = window.setTimeout(() => {
        rebuildTimer = null
        rebuild()
      }, delay)
    }
    // endregion

    // region 悬停卡片
    const handleMouseMove = (event: MouseEvent): void => {
      if (!highlightEnabled) return
      lastMouseX = event.clientX
      lastMouseY = event.clientY
      if (hoverFrame !== null) return

      hoverFrame = window.requestAnimationFrame(() => {
        hoverFrame = null
        const caret = document.caretRangeFromPoint(lastMouseX, lastMouseY)
        if (!caret) {
          setHover(null)
          return
        }

        const match = currentMatches.find((item) =>
          item.range.isPointInRange(caret.startContainer, caret.startOffset)
        )
        if (!match) {
          setHover(null)
          return
        }

        // 卡片放在鼠标右下方，并限制在视口内
        const left = Math.max(8, Math.min(lastMouseX + 14, window.innerWidth - 332))
        const top = Math.max(8, Math.min(lastMouseY + 16, window.innerHeight - 210))
        setHover({ entity: match.entity, left, top })
      })
    }

    const hideHover = (): void => setHover(null)
    // endregion

    // region 自动完成
    const hidePopup = (): void => {
      pendingRangeRef.current = null
      suggestionsRef.current = []
      activeIndexRef.current = 0
      setPopup(null)
    }

    /** 在预展开的匹配词中查找候选，包含/前缀由 mode 决定 */
    const findSuggestions = (query: string, mode: 'prefix' | 'at'): Suggestion[] => {
      const normalized = query.toLowerCase()
      const bestScores = new Map<string, Suggestion>()

      for (const entry of suggestionEntries) {
        let best: number | null = null
        for (const term of entry.terms) {
          const hit =
            mode === 'at' ? term.value.includes(normalized) : term.value.startsWith(normalized)
          if (!hit) continue

          // 名称/别名优先，全拼次之，首字母最后；完全匹配再提前
          let score =
            term.kind === 'name' ? 0 : term.kind === 'alias' ? 2 : term.kind === 'pinyin' ? 4 : 6
          if (term.value === normalized) score -= 1
          if (best === null || score < best) best = score
        }

        if (best !== null) {
          const existing = bestScores.get(entry.entity.id)
          if (!existing || best < existing.score) {
            bestScores.set(entry.entity.id, { entity: entry.entity, score: best })
          }
        }
      }

      return [...bestScores.values()]
        .sort((a, b) => a.score - b.score || a.entity.name.length - b.entity.name.length)
        .slice(0, 8)
    }

    /** 中文前缀可能夹在整句里，从最长后缀开始尝试匹配；length 为真正匹配的后缀长度 */
    const findAutoSuggestions = (
      run: string
    ): { items: Suggestion[]; length: number } => {
      const isLatin = /^[A-Za-z0-9]+$/.test(run)
      if (isLatin) {
        return {
          items: run.length >= 2 ? findSuggestions(run, 'prefix') : [],
          length: run.length
        }
      }

      const minLength = run.length > 1 ? 2 : 1
      for (let length = run.length; length >= minLength; length--) {
        const items = findSuggestions(run.slice(-length), 'prefix')
        if (items.length > 0) return { items, length }
      }
      return { items: [], length: 0 }
    }

    /** 根据当前光标前的文本计算候选并显示弹层 */
    const detect = (root: HTMLElement): void => {
      detectFrame = null
      if (suppressNextDetect) {
        suppressNextDetect = false
        return
      }
      if (!autocompleteEnabled || isComposing) {
        hidePopup()
        return
      }

      const selection = window.getSelection()
      if (!selection || !selection.isCollapsed || selection.rangeCount === 0) {
        hidePopup()
        return
      }

      const anchor = selection.anchorNode
      if (!anchor || anchor.nodeType !== Node.TEXT_NODE || !root.contains(anchor)) {
        hidePopup()
        return
      }

      // 代码、链接内不触发
      if (anchor.parentElement?.closest('code, pre, a')) {
        hidePopup()
        return
      }

      const text = anchor.nodeValue ?? ''
      const offset = selection.anchorOffset
      const before = text.slice(0, offset)

      // @ 触发：显示全部候选并支持包含匹配
      const atIndex = before.lastIndexOf('@')
      if (atIndex >= 0) {
        const query = before.slice(atIndex + 1)
        if (!/\s/.test(query) && query.length <= 30) {
          const items = findSuggestions(query, 'at')
          if (items.length > 0) {
            showPopup(anchor, atIndex, offset, items)
            return
          }
        }
      }

      // 前缀自动匹配：英文/数字按整段，中文取句子末尾最多 8 个字
      const latinMatch = before.match(/[A-Za-z0-9]+$/)
      if (latinMatch) {
        const run = latinMatch[0]
        if (run.length >= 2) {
          const result = findAutoSuggestions(run)
          if (result.items.length > 0) {
            showPopup(anchor, offset - result.length, offset, result.items)
            return
          }
        }
        hidePopup()
        return
      }

      const cjkMatch = before.match(/[\u4e00-\u9fa5]+$/)
      if (cjkMatch) {
        const run = cjkMatch[0].slice(-8)
        const result = findAutoSuggestions(run)
        if (result.items.length > 0) {
          showPopup(anchor, offset - result.length, offset, result.items)
          return
        }
      }

      hidePopup()
    }

    /** 显示自动完成弹层并记录待替换范围 */
    const showPopup = (
      anchor: Node,
      startOffset: number,
      endOffset: number,
      items: Suggestion[]
    ): void => {
      const range = document.createRange()
      range.setStart(anchor, startOffset)
      range.setEnd(anchor, endOffset)
      pendingRangeRef.current = range
      suggestionsRef.current = items
      activeIndexRef.current = 0

      const rect = range.getBoundingClientRect()
      const width = 300
      const height = Math.min(items.length * 46 + 10, 270)
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
      let top = rect.bottom + 6
      if (top + height > window.innerHeight) {
        top = Math.max(8, rect.top - height - 6)
      }

      setPopup({ items, left, top, activeIndex: 0 })
    }

    /** 用规范名称替换用户已输入的前缀/别名/拼音 */
    const applySuggestion = (entity: LoreEntity): void => {
      const range = pendingRangeRef.current
      if (!range || !editorRoot) {
        hidePopup()
        return
      }

      const selection = window.getSelection()
      if (!selection) {
        hidePopup()
        return
      }

      editorRoot.focus()
      selection.removeAllRanges()
      selection.addRange(range)

      // 插入本身会触发 input 事件，先标记跳过下一次检测
      suppressNextDetect = true
      window.setTimeout(() => {
        suppressNextDetect = false
      }, 150)

      // execCommand 在 contenteditable 中会走 Lexical 的输入流程，保证 MDXEditor 状态同步
      const inserted = document.execCommand('insertText', false, entity.name)
      if (!inserted && range.startContainer.nodeType === Node.TEXT_NODE) {
        // 兜底：直接修改文本节点并派发 input 事件
        const textNode = range.startContainer as Text
        textNode.replaceData(
          range.startOffset,
          range.endOffset - range.startOffset,
          entity.name
        )
        textNode.parentElement?.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: entity.name })
        )
      }

      hidePopup()
      scheduleRebuild(0)
    }
    applySuggestionRef.current = applySuggestion

    const scheduleDetect = (root: HTMLElement): void => {
      if (detectFrame !== null) window.cancelAnimationFrame(detectFrame)
      detectFrame = window.requestAnimationFrame(() => detect(root))
    }

    const handleInput = (): void => {
      if (!editorRoot || !autocompleteEnabled) return
      if (isComposing) return
      scheduleDetect(editorRoot)
    }

    const handleCompositionStart = (): void => {
      isComposing = true
      hidePopup()
    }

    const handleCompositionEnd = (): void => {
      isComposing = false
      if (editorRoot) scheduleDetect(editorRoot)
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!popupRef.current) return

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        const items = suggestionsRef.current
        if (items.length === 0) return
        const delta = event.key === 'ArrowDown' ? 1 : -1
        const next = (activeIndexRef.current + delta + items.length) % items.length
        activeIndexRef.current = next
        setPopup((prev) => (prev ? { ...prev, activeIndex: next } : prev))
        return
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = suggestionsRef.current[activeIndexRef.current]
        if (!item) return
        event.preventDefault()
        event.stopPropagation()
        applySuggestion(item.entity)
        return
      }

      if (event.key === 'Escape') {
        event.preventDefault()
        hidePopup()
        return
      }

      // 光标离开当前输入位置时关闭候选，避免回车替换错误范围
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
        hidePopup()
      }
    }

    const handleSelectionChange = (): void => {
      if (!popupRef.current || !editorRoot) return
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0 || !editorRoot.contains(selection.anchorNode)) {
        hidePopup()
      }
    }

    const handleDocumentMouseDown = (event: MouseEvent): void => {
      if (!popupRef.current) return
      const target = event.target as Node
      if (popupElementRef.current?.contains(target)) return
      if (editorRoot?.contains(target)) return
      hidePopup()
    }
    // endregion

    /** 绑定所有 DOM 监听，返回清理函数 */
    const attach = (root: HTMLElement): (() => void) => {
      editorRoot = root

      contentObserver = new MutationObserver(() => {
        if (isComposing) return
        scheduleRebuild()
      })
      contentObserver.observe(root, {
        childList: true,
        subtree: true,
        characterData: true
      })

      root.addEventListener('mousemove', handleMouseMove)
      root.addEventListener('mouseleave', hideHover)
      root.addEventListener('scroll', hideHover, true)
      root.addEventListener('input', handleInput)
      root.addEventListener('compositionstart', handleCompositionStart)
      root.addEventListener('compositionend', handleCompositionEnd)
      document.addEventListener('keydown', handleKeyDown, true)
      document.addEventListener('selectionchange', handleSelectionChange)
      document.addEventListener('mousedown', handleDocumentMouseDown, true)

      scheduleRebuild(0)

      return () => {
        contentObserver?.disconnect()
        contentObserver = null
        root.removeEventListener('mousemove', handleMouseMove)
        root.removeEventListener('mouseleave', hideHover)
        root.removeEventListener('scroll', hideHover, true)
        root.removeEventListener('input', handleInput)
        root.removeEventListener('compositionstart', handleCompositionStart)
        root.removeEventListener('compositionend', handleCompositionEnd)
        document.removeEventListener('keydown', handleKeyDown, true)
        document.removeEventListener('selectionchange', handleSelectionChange)
        document.removeEventListener('mousedown', handleDocumentMouseDown, true)

        if (rebuildTimer !== null) {
          window.clearTimeout(rebuildTimer)
          rebuildTimer = null
        }
        if (detectFrame !== null) {
          window.cancelAnimationFrame(detectFrame)
          detectFrame = null
        }
        if (hoverFrame !== null) {
          window.cancelAnimationFrame(hoverFrame)
          hoverFrame = null
        }

        clearHighlights()
        currentMatches = []
        setHover(null)
        hidePopup()
        editorRoot = null
      }
    }

    // 编辑器可能异步挂载，先尝试查找，找不到时监听容器变化
    let teardown: (() => void) | null = null
    const root = container.querySelector<HTMLElement>('[contenteditable="true"]')
    if (root) {
      teardown = attach(root)
    } else {
      retryObserver = new MutationObserver(() => {
        const nextRoot = container.querySelector<HTMLElement>('[contenteditable="true"]')
        if (!nextRoot) return
        retryObserver?.disconnect()
        retryObserver = null
        teardown = attach(nextRoot)
      })
      retryObserver.observe(container, { childList: true, subtree: true })
    }

    return () => {
      retryObserver?.disconnect()
      retryObserver = null
      teardown?.()
    }
  }, [containerRef, entities, types, highlightEnabled, autocompleteEnabled])

  // 悬停实体变化时按需加载头像；路径为空或加载失败时使用类型图标回退
  useEffect(() => {
    const avatar = hover?.entity.avatar?.trim()
    setHoverAvatar(null)
    if (!avatar) return

    let cancelled = false
    void loadLoreAvatar(workspacePath, avatar).then((url) => {
      if (!cancelled) setHoverAvatar(url)
    })
    return () => {
      cancelled = true
    }
  }, [hover?.entity.id, hover?.entity.avatar, workspacePath])

  if (typeof document === 'undefined' || (!hover && !popup)) return null

  const getType = (entity: LoreEntity): LoreType | undefined =>
    types.find((type) => type.key === entity.type)

  return createPortal(
    <>
      {/* 悬停卡片：不拦截鼠标，避免干扰检查文字 */}
      {hover && (
        <div
          className='fixed z-[1000] w-80 rounded-md border border-gray-200 bg-white px-3 py-2 shadow-lg pointer-events-none'
          style={{ left: hover.left, top: hover.top }}
        >
          <div className='flex items-start gap-2'>
            {/* 有头像时优先展示；无头像或加载失败时回退为类型色图标 */}
            {hoverAvatar ? (
              <img
                src={hoverAvatar}
                alt=''
                className='h-10 w-10 shrink-0 rounded-full border border-gray-200 object-cover'
              />
            ) : (
              <span
                className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base text-white'
                style={{
                  backgroundColor:
                    hover.entity.color || getType(hover.entity)?.color || FALLBACK_COLOR
                }}
              >
                {TYPE_ICONS[getType(hover.entity)?.iconKey ?? 'tag']}
              </span>
            )}
            <div className='min-w-0 flex-1'>
              <div className='flex items-center gap-2'>
                <span className='truncate text-sm font-medium text-gray-800'>
                  {hover.entity.name}
                </span>
                <span className='ml-auto shrink-0 text-xs text-gray-400'>
                  {getType(hover.entity)?.label ?? hover.entity.type}
                </span>
              </div>
              {hover.entity.summary && (
                <div className='mt-1 text-xs text-gray-600'>{hover.entity.summary}</div>
              )}
              {hover.entity.aliases.length > 0 && (
                <div className='mt-1 text-xs text-gray-400'>
                  别名：{hover.entity.aliases.join('、')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 自动完成弹层 */}
      {popup && (
        <div
          ref={popupElementRef}
          className='fixed z-[1001] w-[300px] overflow-hidden rounded-md border border-gray-200 bg-white py-1 shadow-xl'
          style={{ left: popup.left, top: popup.top }}
        >
          {popup.items.map((item, index) => {
            const type = getType(item.entity)
            return (
              <button
                key={item.entity.id}
                type='button'
                className={`flex w-full items-start gap-2 px-3 py-1.5 text-left ${
                  index === popup.activeIndex ? 'bg-blue-50' : 'hover:bg-gray-50'
                }`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => {
                  activeIndexRef.current = index
                  setPopup((prev) => (prev ? { ...prev, activeIndex: index } : prev))
                }}
                onClick={() => applySuggestionRef.current(item.entity)}
              >
                <span
                  className='mt-1 inline-block h-2 w-2 rounded-full shrink-0'
                  style={{ backgroundColor: item.entity.color || type?.color || FALLBACK_COLOR }}
                />
                <span className='min-w-0 flex-1'>
                  <span className='flex items-center gap-2'>
                    <span className='truncate text-sm text-gray-800'>{item.entity.name}</span>
                    <span className='ml-auto shrink-0 text-xs text-gray-400'>
                      {type?.label ?? item.entity.type}
                    </span>
                  </span>
                  <span className='block truncate text-xs text-gray-400'>
                    {item.entity.summary ||
                      (item.entity.aliases.length > 0
                        ? `别名：${item.entity.aliases.join('、')}`
                        : '')}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </>,
    document.body
  )
}
