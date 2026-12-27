import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { RangeSetBuilder, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  hoverTooltip,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate
} from '@codemirror/view'
import type { LoreEntity, LoreType } from '../../../utils/lore'
import { buildLoreMatchTerms, type LoreMatchTerm } from '../utils/loreSearch'
import { loadLoreAvatar } from '../utils/loreAvatar'

/** 写作辅助所需的设定数据 */
export interface LoreAssistData {
  entities: LoreEntity[]
  types: LoreType[]
  workspacePath: string
}

/** 名称/别名索引项 */
interface LoreTermIndexItem {
  term: string
  entity: LoreEntity
}

/**
 * 构建名称/别名索引，统一小写并按长度倒序。
 * 长词优先可以让“小明的剑”优先于“小明”，减少重叠标记。
 */
function buildTermIndex(entities: LoreEntity[]): LoreTermIndexItem[] {
  const items: LoreTermIndexItem[] = []
  for (const entity of entities) {
    for (const text of [entity.name, ...entity.aliases]) {
      const term = text.trim().toLowerCase()
      if (term) items.push({ term, entity })
    }
  }
  items.sort((a, b) => b.term.length - a.term.length)
  return items
}

/**
 * 扫描当前可见区域，为命中的设定名称生成虚线下划线装饰。
 * 只处理可见范围，长章节滚动时不会产生大量不可见装饰。
 */
function buildLoreDecorations(
  view: EditorView,
  getData: () => LoreAssistData | null
): DecorationSet {
  const data = getData()
  if (!data || data.entities.length === 0) return Decoration.none

  const index = buildTermIndex(data.entities)
  const ranges: Array<{ from: number; to: number; decoration: Decoration }> = []

  for (const visible of view.visibleRanges) {
    const text = view.state.sliceDoc(visible.from, visible.to).toLowerCase()
    for (const item of index) {
      let position = text.indexOf(item.term)
      while (position !== -1) {
        const from = visible.from + position
        const to = from + item.term.length
        // 跳过与已标记区间重叠的命中，保证装饰按位置有序且不互相覆盖
        const overlapped = ranges.some((range) => from < range.to && to > range.from)
        if (!overlapped) {
          ranges.push({
            from,
            to,
            decoration: Decoration.mark({
              class: 'cm-lore-term',
              attributes: {
                style: `border-bottom: 1px dashed ${item.entity.color || '#94a3b8'}`
              }
            })
          })
        }
        position = text.indexOf(item.term, position + item.term.length)
      }
    }
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to)
  const builder = new RangeSetBuilder<Decoration>()
  for (const range of ranges) builder.add(range.from, range.to, range.decoration)
  return builder.finish()
}

/** 在指定位置附近查找命中的设定条目 */
function findEntityAt(
  view: EditorView,
  position: number,
  data: LoreAssistData
): { entity: LoreEntity; from: number; to: number } | null {
  const line = view.state.doc.lineAt(position)
  const text = line.text.toLowerCase()
  const offset = position - line.from
  let best: { entity: LoreEntity; from: number; to: number; length: number } | null = null

  for (const entity of data.entities) {
    for (const raw of [entity.name, ...entity.aliases]) {
      const term = raw.trim().toLowerCase()
      if (!term) continue
      let index = text.indexOf(term)
      while (index !== -1) {
        // 鼠标位置落在词内才算命中
        if (index <= offset && offset <= index + term.length) {
          if (!best || term.length > best.length) {
            best = {
              entity,
              from: line.from + index,
              to: line.from + index + term.length,
              length: term.length
            }
          }
        }
        index = text.indexOf(term, index + 1)
      }
    }
  }

  return best ? { entity: best.entity, from: best.from, to: best.to } : null
}

/** 取条目的一句话简介：优先 summary，其次截取正文前 80 字 */
function pickSummary(entity: LoreEntity): string {
  if (entity.summary.trim()) return entity.summary.trim()
  const plain = entity.description.replace(/[#>*`\-[\]()]/g, ' ').replace(/\s+/g, ' ').trim()
  return plain.slice(0, 80)
}

/** 去掉常见 Markdown 标记，得到用于展示的纯文本 */
function toPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]()!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 创建小号分组标题 */
function createSectionLabel(text: string): HTMLElement {
  const label = document.createElement('div')
  label.style.cssText = 'font-size:11px;font-weight:600;color:#94a3b8;margin:6px 0 2px'
  label.textContent = text
  return label
}

/** 创建悬停卡片 DOM：基础资料 + 少量字段/关系 + 查看详情入口 */
function createLoreCard(
  entity: LoreEntity,
  data: LoreAssistData,
  onOpenDetail?: (entity: LoreEntity) => void
): HTMLElement {
  const card = document.createElement('div')
  card.style.cssText =
    'display:flex;flex-direction:column;gap:6px;width:300px;padding:12px 14px;font-size:12px;line-height:1.6;color:#334155;background:#fff'

  // 头部：头像、名称、类型与别名
  const header = document.createElement('div')
  header.style.cssText = 'display:flex;gap:10px;align-items:flex-start'

  const avatar = entity.avatar?.trim()
  if (avatar) {
    const image = document.createElement('img')
    image.style.cssText =
      'width:44px;height:44px;border-radius:8px;object-fit:cover;flex:0 0 auto;background:#f1f5f9'
    void loadLoreAvatar(data.workspacePath, avatar).then((url) => {
      if (url) image.src = url
      else image.remove()
    })
    header.append(image)
  }

  const info = document.createElement('div')
  info.style.cssText = 'min-width:0;flex:1'

  const titleRow = document.createElement('div')
  titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap'
  const title = document.createElement('span')
  title.style.cssText = 'font-weight:600;color:#0f172a;font-size:13px'
  title.textContent = entity.name
  titleRow.append(title)

  const type = data.types.find((item) => item.key === entity.type)
  const chip = document.createElement('span')
  const chipColor = entity.color || type?.color || '#94a3b8'
  chip.style.cssText = `display:inline-block;font-size:10px;line-height:16px;padding:0 6px;border-radius:999px;border:1px solid ${chipColor};color:${chipColor}`
  chip.textContent = type?.label ?? '未分类'
  titleRow.append(chip)
  info.append(titleRow)

  const aliases = entity.aliases.filter((alias) => alias.trim() && alias !== entity.name)
  if (aliases.length > 0) {
    const aliasLine = document.createElement('div')
    aliasLine.style.cssText = 'font-size:11px;color:#94a3b8;margin-top:1px'
    aliasLine.textContent = `别名：${aliases.join('、')}`
    info.append(aliasLine)
  }
  header.append(info)
  card.append(header)

  // 可滚动内容区：简介、详情摘要、字段与关系
  const content = document.createElement('div')
  content.style.cssText = 'max-height:240px;overflow:auto;overscroll-behavior:contain;padding-right:2px'

  const summary = pickSummary(entity)
  if (summary) {
    const summaryLine = document.createElement('div')
    summaryLine.style.cssText = 'color:#475569'
    summaryLine.textContent = summary
    content.append(summaryLine)
  }

  const descriptionText = toPlainText(entity.description)
  if (descriptionText && descriptionText !== summary) {
    const description = document.createElement('div')
    description.style.cssText = 'color:#64748b;margin-top:2px'
    description.textContent =
      descriptionText.length > 160 ? `${descriptionText.slice(0, 160)}…` : descriptionText
    content.append(description)
  }

  const fields = entity.fields.filter((field) => field.value.trim())
  if (fields.length > 0) {
    content.append(createSectionLabel('资料'))
    for (const field of fields.slice(0, 6)) {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;gap:6px;padding:1px 0'
      const key = document.createElement('span')
      key.style.cssText = 'flex:0 0 52px;color:#94a3b8'
      key.textContent = field.label
      const value = document.createElement('span')
      value.style.cssText = 'min-width:0;color:#475569;word-break:break-word'
      value.textContent = field.value
      row.append(key, value)
      content.append(row)
    }
    if (fields.length > 6) {
      const more = document.createElement('div')
      more.style.cssText = 'font-size:11px;color:#94a3b8'
      more.textContent = `还有 ${fields.length - 6} 项，点击查看详情`
      content.append(more)
    }
  }

  const relations = entity.relations.filter((relation) => relation.label.trim() || relation.entityId)
  if (relations.length > 0) {
    content.append(createSectionLabel('关系'))
    for (const relation of relations.slice(0, 4)) {
      const target = data.entities.find((item) => item.id === relation.entityId)
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;gap:6px;padding:1px 0'
      const key = document.createElement('span')
      key.style.cssText = 'flex:0 0 52px;color:#94a3b8'
      key.textContent = relation.label || '关联'
      const value = document.createElement('span')
      value.style.cssText = 'min-width:0;color:#475569;word-break:break-word'
      value.textContent = target?.name ?? '未知条目'
      row.append(key, value)
      content.append(row)
    }
    if (relations.length > 4) {
      const more = document.createElement('div')
      more.style.cssText = 'font-size:11px;color:#94a3b8'
      more.textContent = `还有 ${relations.length - 4} 条关系，点击查看详情`
      content.append(more)
    }
  }

  if (content.childNodes.length > 0) card.append(content)

  // 底部固定入口：不随内容滚动，方便随时打开完整详情
  if (onOpenDetail) {
    const footer = document.createElement('div')
    footer.style.cssText = 'display:flex;justify-content:flex-end;border-top:1px solid #f1f5f9;padding-top:6px'
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '查看详情'
    button.style.cssText =
      'border:none;background:transparent;color:#4f46e5;font-size:12px;cursor:pointer;padding:2px 0'
    // 阻止编辑器抢占焦点，保证点击能稳定触发
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      onOpenDetail(entity)
    })
    footer.append(button)
    card.append(footer)
  }

  return card
}

/**
 * 设定名称高亮与悬停卡片。
 * 开关关闭时由外部直接不挂载该扩展。
 */
export function createLoreHighlightExtension(
  getData: () => LoreAssistData | null,
  onOpenDetail?: (entity: LoreEntity) => void
): Extension {
  const highlightPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = buildLoreDecorations(view, getData)
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildLoreDecorations(update.view, getData)
        }
      }
    },
    { decorations: (plugin) => plugin.decorations }
  )

  const hoverExtension = hoverTooltip(
    (view, position): Tooltip | null => {
      const data = getData()
      if (!data) return null
      const match = findEntityAt(view, position, data)
      if (!match) return null
      return {
        pos: match.from,
        end: match.to,
        above: true,
        create: () => ({ dom: createLoreCard(match.entity, data, onOpenDetail) })
      }
    },
    { hoverTime: 350, hideOnChange: true }
  )

  return [highlightPlugin, hoverExtension]
}

/** 候选命中方式优先级：名称 > 别名 > 全拼 > 首字母，数值越小越靠前 */
const MATCH_KIND_PRIORITY: Record<LoreMatchTerm['kind'], number> = {
  name: 0,
  alias: 1,
  pinyin: 2,
  initials: 3
}

/** 拼音类命中在候选右侧额外标注；名称命中不标注，保持原有展示 */
const MATCH_KIND_LABELS: Partial<Record<LoreMatchTerm['kind'], string>> = {
  alias: '别名',
  pinyin: '拼音',
  initials: '首字母'
}

/** 创建自动完成扩展：按名称/别名/拼音前缀匹配设定条目 */
export function createLoreAutocompleteExtension(getData: () => LoreAssistData | null): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    const data = getData()
    if (!data || data.entities.length === 0) return null

    // 预先建立条目与匹配词的对应关系，并计算最长匹配词长度
    const entries = data.entities.map((entity) => ({
      entity,
      terms: buildLoreMatchTerms(entity)
    }))
    let maxTermLength = 1
    for (const entry of entries) {
      for (const term of entry.terms) {
        maxTermLength = Math.max(maxTermLength, term.value.length)
      }
    }

    const pos = context.pos
    // 只回看最长匹配词所需的窗口，避免把整段正文当作查询词
    const windowStart = Math.max(0, pos - Math.min(maxTermLength, 32))
    const before = context.state.sliceDoc(windowStart, pos).toLowerCase()

    // 从最长后缀开始找：谁离光标最近、输入得最完整，就优先用谁
    let prefix = ''
    for (let length = before.length; length >= 1; length--) {
      const suffix = before.slice(before.length - length)
      const matched = entries.some((entry) =>
        entry.terms.some((term) => term.value.startsWith(suffix))
      )
      if (!matched) continue

      // 拼音/英文前缀要求词边界，避免在英文单词中间误触发
      if (/[a-z0-9_]/.test(suffix.charAt(0))) {
        const preceding =
          pos - length > 0 ? context.state.sliceDoc(pos - length - 1, pos - length) : ''
        if (/[a-z0-9_]/i.test(preceding)) continue
      }

      prefix = suffix
      break
    }

    // 没有匹配到最新输入时，只有手动触发（Ctrl+Space）才列出全部
    if (!prefix && !context.explicit) return null

    // 候选与最佳命中方式：同一方式内按名字长度排序，短名更容易被选中
    const candidates: Array<{ option: Completion; kind: LoreMatchTerm['kind'] }> = []
    const seen = new Set<string>()

    for (const { entity, terms } of entries) {
      if (seen.has(entity.id)) continue

      // 取该条目命中的最高优先级方式（名称优先于拼音、首字母等）
      let kind: LoreMatchTerm['kind'] | null = null
      for (const term of terms) {
        if (!term.value.startsWith(prefix)) continue
        if (!kind || MATCH_KIND_PRIORITY[term.kind] < MATCH_KIND_PRIORITY[kind]) {
          kind = term.kind
        }
      }
      if (!kind) continue
      // 名称已经完整打出时不再重复提示
      if (prefix && entity.name.toLowerCase() === prefix) continue

      seen.add(entity.id)
      const type = data.types.find((item) => item.key === entity.type)
      const kindLabel = MATCH_KIND_LABELS[kind]
      candidates.push({
        kind,
        option: {
          label: entity.name,
          // 类型标签 + 命中方式，便于确认候选是拼音还是名称命中
          detail: kindLabel ? `${type?.label ?? '未分类'} · ${kindLabel}` : type?.label,
          apply: entity.name
        }
      })
    }

    if (candidates.length === 0) return null

    // 名称命中优先，其次别名、全拼、首字母；同类型短名优先
    candidates.sort(
      (a, b) =>
        MATCH_KIND_PRIORITY[a.kind] - MATCH_KIND_PRIORITY[b.kind] ||
        a.option.label.length - b.option.label.length
    )

    return {
      from: pos - prefix.length,
      options: candidates.map((candidate) => candidate.option),
      // 名称/别名/全拼/首字母的匹配已在上面完成，这里必须关闭库自带的过滤：
      // 否则输入 lmy 时会拿它去匹配候选 label（中文名），候选会被全部过滤掉。
      // 关闭过滤后不能再给 validFor，否则续输入时行为不确定。
      filter: false
    }
  }

  return autocompletion({
    override: [source],
    activateOnTyping: true,
    maxRenderedOptions: 8
  })
}
