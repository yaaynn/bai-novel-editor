import pinyin from 'pinyin'
import type { LoreEntity } from '../../../utils/lore'

/** 写作辅助使用的匹配词：名称/别名/全拼/首字母 */
export interface LoreMatchTerm {
  kind: 'name' | 'alias' | 'pinyin' | 'initials'
  /** 统一小写，匹配时不需要再转换 */
  value: string
}

/**
 * 构造单个条目的匹配词：名称与别名各自生成全拼、首字母，
 * 供自动完成按前缀或包含关系匹配。
 */
export function buildLoreMatchTerms(entity: LoreEntity): LoreMatchTerm[] {
  const terms: LoreMatchTerm[] = []

  for (const [index, text] of [entity.name, ...entity.aliases].entries()) {
    if (!text) continue
    terms.push({ kind: index === 0 ? 'name' : 'alias', value: text.toLowerCase() })

    const fullPinyin = pinyin(text, {
      style: pinyin.STYLE_NORMAL,
      heteronym: false
    })
      .flat()
      .join('')
    const initials = pinyin(text, {
      style: pinyin.STYLE_FIRST_LETTER,
      heteronym: false
    })
      .flat()
      .join('')

    if (fullPinyin) terms.push({ kind: 'pinyin', value: fullPinyin.toLowerCase() })
    if (initials) terms.push({ kind: 'initials', value: initials.toLowerCase() })
  }

  return terms
}

/**
 * 构建设定条目的搜索文本：名称、别名、全拼、拼音首字母。
 * 在条目列表变化时统一计算一次，避免每次输入都重复转换拼音。
 */
export function buildLoreSearchText(entity: LoreEntity): string {
  const pieces: string[] = [entity.name, ...entity.aliases]

  for (const text of [entity.name, ...entity.aliases]) {
    if (!text) continue
    const fullPinyin = pinyin(text, {
      style: pinyin.STYLE_NORMAL,
      heteronym: false
    })
      .flat()
      .join('')
    const initials = pinyin(text, {
      style: pinyin.STYLE_FIRST_LETTER,
      heteronym: false
    })
      .flat()
      .join('')
    pieces.push(fullPinyin, initials)
  }

  return pieces.join(' ').toLowerCase()
}

/**
 * 判断条目是否匹配搜索词。
 * 支持：名称/别名包含、全拼包含、拼音首字母包含；忽略空格和大小写。
 */
export function matchesLoreQuery(
  entity: LoreEntity,
  searchText: string,
  query: string
): boolean {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, '')
  if (!normalized) return true

  if (entity.name.toLowerCase().includes(normalized)) return true
  if (entity.aliases.some((alias) => alias.toLowerCase().includes(normalized))) return true

  return searchText.replace(/\s+/g, '').includes(normalized)
}
