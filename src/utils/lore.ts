/**
 * 设定库（Lore）共享数据模型。
 * 该文件不依赖 React / Electron，主进程与渲染层共用同一套类型和默认配置。
 */

/** 设定文件在工作区根目录下的文件名（隐藏文件） */
export const LORE_FILE_NAME = '.lore'

/** 设定文件当前版本，后续结构变化时用于迁移 */
export const LORE_FILE_VERSION = 1

/** 类型图标标识：渲染层据此选择具体图标 */
export type LoreIconKey = 'user' | 'camera' | 'tool' | 'thunderbolt' | 'team' | 'tag'

/** 类型字段模板：新建条目时按此生成初始字段 */
export interface LoreFieldDef {
  key: string
  label: string
}

/** 设定类型定义（人物 / 场景 / 装备 / 技能 / 势力 / 自定义） */
export interface LoreType {
  key: string
  label: string
  color: string
  iconKey: LoreIconKey
  fields: LoreFieldDef[]
}

/** 条目字段值 */
export interface LoreFieldValue {
  key: string
  label: string
  value: string
}

/** 条目之间的关联关系 */
export interface LoreRelation {
  entityId: string
  label: string
}

/** 单个设定条目 */
export interface LoreEntity {
  id: string
  /** 所属类型 key，对应 LoreType.key */
  type: string
  name: string
  /** 别名、称号等，写作提示时与名称一起参与匹配 */
  aliases: string[]
  /** 悬停卡片的一句话简介 */
  summary: string
  /** Markdown 详情 */
  description: string
  /** 头像或图片路径（可选） */
  avatar?: string
  /** 覆盖类型默认颜色（可选） */
  color?: string
  /** 字段值：包含类型模板字段与自定义字段 */
  fields: LoreFieldValue[]
  relations: LoreRelation[]
  createdAt: number
  updatedAt: number
}

/** .lore 文件结构 */
export interface LoreFile {
  version: number
  types: LoreType[]
  entities: LoreEntity[]
}

/** 默认设定类型：与资源管理器中的角色/场景/装备/技能/势力入口一一对应 */
export const DEFAULT_LORE_TYPES: LoreType[] = [
  {
    key: 'character',
    label: '人物',
    color: '#1890ff',
    iconKey: 'user',
    fields: [
      { key: 'gender', label: '性别' },
      { key: 'age', label: '年龄' },
      { key: 'identity', label: '身份' },
      { key: 'appearance', label: '外貌' }
    ]
  },
  {
    key: 'scene',
    label: '场景',
    color: '#52c41a',
    iconKey: 'camera',
    fields: [
      { key: 'region', label: '地区' },
      { key: 'climate', label: '气候' },
      { key: 'landmarks', label: '重要地点' }
    ]
  },
  {
    key: 'equipment',
    label: '装备',
    color: '#fa8c16',
    iconKey: 'tool',
    fields: [
      { key: 'category', label: '类型' },
      { key: 'grade', label: '品阶' },
      { key: 'origin', label: '来历' }
    ]
  },
  {
    key: 'skill',
    label: '技能',
    color: '#722ed1',
    iconKey: 'thunderbolt',
    fields: [
      { key: 'category', label: '类型' },
      { key: 'level', label: '等级' },
      { key: 'origin', label: '来源' }
    ]
  },
  {
    key: 'faction',
    label: '势力',
    color: '#eb2f96',
    iconKey: 'team',
    fields: [
      { key: 'category', label: '类型' },
      { key: 'leader', label: '首领' },
      { key: 'stance', label: '立场' }
    ]
  }
]

/** 生成设定条目 ID */
export function generateLoreEntityId(): string {
  return `lore_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}

/** 生成自定义类型 key */
export function generateLoreTypeKey(): string {
  return `custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
}

/** 深拷贝默认类型，避免运行时修改污染常量 */
function cloneDefaultTypes(): LoreType[] {
  return DEFAULT_LORE_TYPES.map((type) => ({
    ...type,
    fields: type.fields.map((field) => ({ ...field }))
  }))
}

/** 创建空的设定库 */
export function createDefaultLoreFile(): LoreFile {
  return {
    version: LORE_FILE_VERSION,
    types: cloneDefaultTypes(),
    entities: []
  }
}

/** 根据类型创建新条目，并填充模板字段 */
export function createLoreEntity(type: LoreType, name = '新设定'): LoreEntity {
  const now = Date.now()
  return {
    id: generateLoreEntityId(),
    type: type.key,
    name,
    aliases: [],
    summary: '',
    description: '',
    fields: type.fields.map((field) => ({
      key: field.key,
      label: field.label,
      value: ''
    })),
    relations: [],
    createdAt: now,
    updatedAt: now
  }
}

/** 把任意读取结果规范化为可用的 LoreFile，兼容缺字段和旧数据 */
export function normalizeLoreFile(raw: unknown): LoreFile {
  const fallback = createDefaultLoreFile()
  if (!raw || typeof raw !== 'object') return fallback

  const data = raw as Partial<LoreFile>
  const rawTypes = Array.isArray(data.types) ? data.types : []
  const types: LoreType[] = []
  const seenTypes = new Set<string>()

  // 先保留文件中已有的类型，再补齐缺失的默认类型
  for (const rawType of rawTypes) {
    if (!rawType || typeof rawType !== 'object') continue
    const type = rawType as Partial<LoreType>
    if (!type.key || typeof type.key !== 'string' || seenTypes.has(type.key)) continue
    seenTypes.add(type.key)
    types.push({
      key: type.key,
      label: typeof type.label === 'string' && type.label ? type.label : type.key,
      color: typeof type.color === 'string' && type.color ? type.color : '#1890ff',
      iconKey: (type.iconKey as LoreIconKey) || 'tag',
      fields: Array.isArray(type.fields)
        ? type.fields
            .filter((field) => field && typeof field.key === 'string')
            .map((field) => ({
              key: field.key,
              label: typeof field.label === 'string' && field.label ? field.label : field.key
            }))
        : []
    })
  }
  for (const defaultType of fallback.types) {
    if (!seenTypes.has(defaultType.key)) types.push(defaultType)
  }

  const entities: LoreEntity[] = []
  const rawEntities = Array.isArray(data.entities) ? data.entities : []
  for (const rawEntity of rawEntities) {
    if (!rawEntity || typeof rawEntity !== 'object') continue
    const entity = rawEntity as Partial<LoreEntity>
    if (!entity.id || typeof entity.id !== 'string') continue
    const now = Date.now()
    entities.push({
      id: entity.id,
      type: typeof entity.type === 'string' ? entity.type : types[0]?.key ?? 'character',
      name: typeof entity.name === 'string' ? entity.name : '未命名',
      aliases: Array.isArray(entity.aliases)
        ? entity.aliases.filter((alias): alias is string => typeof alias === 'string')
        : [],
      summary: typeof entity.summary === 'string' ? entity.summary : '',
      description: typeof entity.description === 'string' ? entity.description : '',
      avatar: typeof entity.avatar === 'string' ? entity.avatar : undefined,
      color: typeof entity.color === 'string' ? entity.color : undefined,
      fields: Array.isArray(entity.fields)
        ? entity.fields
            .filter((field) => field && typeof field.key === 'string')
            .map((field) => ({
              key: field.key,
              label: typeof field.label === 'string' ? field.label : field.key,
              value: typeof field.value === 'string' ? field.value : ''
            }))
        : [],
      relations: Array.isArray(entity.relations)
        ? entity.relations.filter((relation) => relation && typeof relation.entityId === 'string')
        : [],
      createdAt: typeof entity.createdAt === 'number' ? entity.createdAt : now,
      updatedAt: typeof entity.updatedAt === 'number' ? entity.updatedAt : now
    })
  }

  return {
    version: LORE_FILE_VERSION,
    types,
    entities
  }
}
