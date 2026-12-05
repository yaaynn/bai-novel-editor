/**
 * 兼容旧版角色库：扫描工作区内的 .role 文件，把角色转换为设定条目。
 * 仅供正文写作辅助（名称高亮、悬停卡片、自动完成）读取，不写回磁盘。
 */
import type { LoreEntity } from '../../../utils/lore'
import type { Role, RoleFile } from '../types/role'

/** 旧版角色在设定类型中的映射 key（对应默认类型「人物」） */
const LEGACY_ROLE_TYPE = 'character'

/** 目录树节点的最小结构：主进程返回的节点兼容该结构 */
interface DirectoryTreeNode {
  key: string | number
  isLeaf?: boolean
  children?: DirectoryTreeNode[]
}

/** 递归收集目录树中的 .role 文件路径 */
function collectRolePaths(node: DirectoryTreeNode, output: string[]): void {
  if (node.isLeaf) {
    const filePath = String(node.key)
    if (filePath.toLowerCase().endsWith('.role')) output.push(filePath)
    return
  }
  for (const child of node.children ?? []) {
    collectRolePaths(child, output)
  }
}

/** 把角色的性别、生日与属性拼成一句话简介，供悬停卡片展示 */
function buildRoleSummary(role: Role): string {
  const parts: string[] = []
  if (role.gender?.trim()) parts.push(`性别：${role.gender.trim()}`)
  if (role.birthday?.trim()) parts.push(`生日：${role.birthday.trim()}`)
  for (const attribute of role.attributes ?? []) {
    const value = attribute.value?.trim()
    if (!value) continue
    parts.push(`${attribute.name}：${value}`)
  }
  // 简介控制在一行内，避免悬停卡片过高
  return parts.slice(0, 3).join(' · ')
}

/** 把角色时间线拼成详情文本：按时间倒序，最多 20 条 */
function buildRoleDescription(role: Role): string {
  return (role.timeline ?? [])
    .filter((event) => event.description?.trim())
    .sort((left, right) => (right.date || '').localeCompare(left.date || ''))
    .slice(0, 20)
    .map((event) => {
      const date = event.date?.trim()
      return date ? `${date} ${event.description.trim()}` : event.description.trim()
    })
    .join('\n')
}

/** 把单个角色转换为设定条目；名称为空时跳过 */
function roleToEntity(role: Role, filePath: string): LoreEntity | null {
  const name = role.name?.trim()
  if (!name) return null

  const code = role.code?.trim()
  // 基础字段：性别、生日、编码，再接自定义属性
  const fields: LoreEntity['fields'] = []
  if (role.gender?.trim()) {
    fields.push({ key: 'gender', label: '性别', value: role.gender.trim() })
  }
  if (role.birthday?.trim()) {
    fields.push({ key: 'birthday', label: '生日', value: role.birthday.trim() })
  }
  if (code) {
    fields.push({ key: 'code', label: '编码', value: code })
  }
  for (const attribute of role.attributes ?? []) {
    if (attribute.value?.trim()) {
      fields.push({
        key: attribute.name,
        label: attribute.name,
        value: attribute.value.trim()
      })
    }
  }

  return {
    // 加前缀避免与设定库条目的 id 冲突
    id: `legacy-role:${filePath}:${role.id || name}`,
    type: LEGACY_ROLE_TYPE,
    name,
    // 角色编码作为别名参与匹配
    aliases: code && code !== name ? [code] : [],
    summary: buildRoleSummary(role),
    description: buildRoleDescription(role),
    avatar: role.avatar?.trim() || undefined,
    fields,
    relations: [],
    createdAt: 0,
    updatedAt: 0
  }
}

/**
 * 读取工作区内所有 .role 文件并转换为设定条目。
 * 同名角色只保留第一个，避免自动完成出现重复候选。
 */
export async function loadLegacyRoleEntities(workspacePath: string): Promise<LoreEntity[]> {
  if (!workspacePath) return []

  try {
    const tree = await window.api.getDirectoryTree(workspacePath)
    if (!tree) return []

    const paths: string[] = []
    collectRolePaths(tree as DirectoryTreeNode, paths)
    if (paths.length === 0) return []

    // 并行读取；单个文件损坏时只跳过该文件，不影响其他角色库
    const results = await Promise.all(
      paths.map(async (filePath) => {
        try {
          const content = await window.api.readFile(filePath)
          const data = JSON.parse(content) as RoleFile
          return (data.roles ?? [])
            .map((role) => roleToEntity(role, filePath))
            .filter((entity): entity is LoreEntity => entity !== null)
        } catch (error) {
          console.error(`读取角色库失败: ${filePath}`, error)
          return []
        }
      })
    )

    const entities: LoreEntity[] = []
    const seen = new Set<string>()
    for (const list of results) {
      for (const entity of list) {
        const dedupeKey = entity.name.toLowerCase()
        if (seen.has(dedupeKey)) continue
        seen.add(dedupeKey)
        entities.push(entity)
      }
    }
    return entities
  } catch (error) {
    console.error('扫描角色库失败', error)
    return []
  }
}
