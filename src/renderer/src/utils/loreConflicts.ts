/**
 * 设定冲突检测：用于 AI 提取审核和设定库编辑提示。
 * 只做归一化后的精确匹配（忽略大小写与多余空白），不做模糊/语义判断，避免误报。
 */
import type { LoreEntity } from '../../../utils/lore'

/** 归一化名称：去掉首尾空格、合并连续空白、忽略大小写 */
export function normalizeLoreTerm(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** 单条冲突信息 */
export interface LoreConflict {
  /** 冲突词条在候选中的角色 */
  term: 'name' | 'alias'
  /** 冲突词条的原始文本 */
  value: string
  /** 展示给用户的完整中文说明 */
  message: string
}

/** 冲突检查输入：只需要名称与别名 */
export interface LoreConflictCandidate {
  name: string
  aliases: string[]
}

/** 已有条目中某个词条的归属信息 */
interface ExistingTermOwner {
  entityName: string
  kind: 'name' | 'alias'
}

/** 把已有设定展开为「归一化词条 -> 归属」索引，名称优先于别名 */
function buildExistingIndex(entities: LoreEntity[]): Map<string, ExistingTermOwner> {
  const index = new Map<string, ExistingTermOwner>()
  for (const entity of entities) {
    const nameKey = normalizeLoreTerm(entity.name)
    if (nameKey && !index.has(nameKey)) {
      index.set(nameKey, { entityName: entity.name, kind: 'name' })
    }
    for (const alias of entity.aliases) {
      const aliasKey = normalizeLoreTerm(alias)
      if (aliasKey && !index.has(aliasKey)) {
        index.set(aliasKey, { entityName: entity.name, kind: 'alias' })
      }
    }
  }
  return index
}

/** 展开候选自身的名称与别名，保留原始文本用于提示 */
function collectCandidateTerms(
  candidate: LoreConflictCandidate
): { value: string; term: 'name' | 'alias' }[] {
  const terms: { value: string; term: 'name' | 'alias' }[] = []
  if (normalizeLoreTerm(candidate.name)) {
    terms.push({ value: candidate.name.trim(), term: 'name' })
  }
  for (const alias of candidate.aliases) {
    if (normalizeLoreTerm(alias)) {
      terms.push({ value: alias.trim(), term: 'alias' })
    }
  }
  return terms
}

/** 构造与设定库已有条目的冲突说明 */
function buildExistingMessage(
  term: 'name' | 'alias',
  value: string,
  owner: ExistingTermOwner
): string {
  if (term === 'name' && owner.kind === 'alias') {
    return `名称“${value}”与已有设定「${owner.entityName}」的别名重复`
  }
  if (term === 'alias' && owner.kind === 'name') {
    return `别名“${value}”与已有设定「${owner.entityName}」重复`
  }
  if (term === 'name') {
    return `名称“${value}”与已有设定「${owner.entityName}」重复`
  }
  return `别名“${value}”与已有设定「${owner.entityName}」的别名重复`
}

/**
 * 检测一批候选的冲突，返回与候选顺序一致的冲突列表。
 * 覆盖三类冲突：名称/别名与已有设定重复、候选之间重复。
 */
export function checkLoreConflicts(
  candidates: LoreConflictCandidate[],
  entities: LoreEntity[]
): LoreConflict[][] {
  const existingIndex = buildExistingIndex(entities)
  const candidateTerms = candidates.map(collectCandidateTerms)

  // 候选之间共享的词条索引：归一化词条 -> 候选下标集合
  const sharedKeys = new Map<string, number[]>()
  candidateTerms.forEach((terms, index) => {
    const keys = new Set(terms.map((item) => normalizeLoreTerm(item.value)))
    for (const key of keys) {
      const list = sharedKeys.get(key) ?? []
      list.push(index)
      sharedKeys.set(key, list)
    }
  })

  return candidates.map((_candidate, index) => {
    const conflicts: LoreConflict[] = []
    const seenMessages = new Set<string>()

    /** 去重后写入一条冲突 */
    const pushConflict = (term: 'name' | 'alias', value: string, message: string): void => {
      if (seenMessages.has(message)) return
      seenMessages.add(message)
      conflicts.push({ term, value, message })
    }

    for (const item of candidateTerms[index]) {
      const key = normalizeLoreTerm(item.value)

      // 与设定库已有条目冲突
      const owner = existingIndex.get(key)
      if (owner) {
        pushConflict(item.term, item.value, buildExistingMessage(item.term, item.value, owner))
      }

      // 与同批次其它候选冲突
      const otherIndex = (sharedKeys.get(key) ?? []).find((itemIndex) => itemIndex !== index)
      if (otherIndex !== undefined) {
        const otherName = candidates[otherIndex].name.trim() || `候选 ${otherIndex + 1}`
        const label = item.term === 'name' ? '名称' : '别名'
        pushConflict(item.term, item.value, `${label}“${item.value}”与候选「${otherName}」重复`)
      }
    }

    return conflicts
  })
}
