/**
 * 关系图共享数据模型。
 * 该文件不依赖 React / Electron，主进程与渲染层共用同一套类型和工具函数。
 */

/** 关系图文件在小说目录下的文件名（隐藏文件） */
export const RELATIONS_FILE_NAME = '.relations.json'

/** 关系图文件当前版本，后续结构变化时用于迁移 */
export const RELATIONS_FILE_VERSION = 1

/** 关系连线方向：正向 / 反向 / 双向 */
export type RelationDirection = 'forward' | 'backward' | 'both'

/** 默认连线起点连接柄：节点右侧 */
export const RELATION_SOURCE_HANDLE = 's-right'

/** 默认连线终点连接柄：节点左侧 */
export const RELATION_TARGET_HANDLE = 't-left'

/** 节点四边：每边同时提供起点与终点连接柄 */
const RELATION_HANDLE_SIDES = ['top', 'right', 'bottom', 'left'] as const

export type RelationHandleSide = (typeof RELATION_HANDLE_SIDES)[number]

/** 从连接柄 id 解析所在边；兼容旧数据的 right / left 等写法 */
function resolveHandleSide(handle?: string | null): RelationHandleSide | null {
  if (typeof handle !== 'string') return null
  const value = handle.trim()
  if (!value) return null
  const side = value.startsWith('s-') || value.startsWith('t-') ? value.slice(2) : value
  return (RELATION_HANDLE_SIDES as readonly string[]).includes(side)
    ? (side as RelationHandleSide)
    : null
}

/** 把任意连接柄 id 规范化为起点连接柄（s-<边>） */
export function toRelationSourceHandle(handle?: string | null): string {
  const side = resolveHandleSide(handle)
  return side ? `s-${side}` : RELATION_SOURCE_HANDLE
}

/** 把任意连接柄 id 规范化为终点连接柄（t-<边>） */
export function toRelationTargetHandle(handle?: string | null): string {
  const side = resolveHandleSide(handle)
  return side ? `t-${side}` : RELATION_TARGET_HANDLE
}

/**
 * 关系图节点。
 * 一个设定条目在同一张关系图中最多出现一次，节点 id 由条目 id 派生。
 */
export interface RelationNode {
  /** 节点 id，固定为 node_${entityId} */
  id: string
  /** 对应的设定库条目 id */
  entityId: string
  /** 画布坐标 */
  x: number
  y: number
}

/** 关系连线：source / target 均为节点 id */
export interface RelationEdge {
  id: string
  source: string
  target: string
  /** 起点使用的连接柄：left / right / top / bottom；旧数据为空时按右侧处理 */
  sourceHandle?: string
  /** 终点使用的连接柄：left / right / top / bottom；旧数据为空时按左侧处理 */
  targetHandle?: string
  /** 关系名称，例如“师徒”“位于”“持有” */
  label: string
  /** 关系补充说明 */
  description: string
  /** 箭头方向 */
  direction: RelationDirection
}

/**
 * 关系图版本：完整保存某一时刻的节点与连线。
 * 可绑定章节，从该章节打开关系图时优先展示。
 */
export interface RelationVersion {
  id: string
  name: string
  /** 绑定的章节 id；未绑定表示通用版本 */
  chapterId?: string
  createdAt: number
  updatedAt: number
  nodes: RelationNode[]
  edges: RelationEdge[]
}

/** .relations.json 文件结构 */
export interface RelationsFile {
  version: number
  versions: RelationVersion[]
  /** 当前选中的版本 id */
  activeVersionId?: string
}

/** 读取关系图文件的结果：区分“文件不存在”与“文件损坏” */
export interface ReadRelationsResult {
  data: RelationsFile | null
  /** JSON 解析失败时为 true，界面据此提示并禁止静默覆盖 */
  corrupt: boolean
}

/** 导出关系图 PNG 的请求 */
export interface ExportRelationsImagePayload {
  /** data:image/png;base64,... 格式的图片数据 */
  dataUrl: string
  /** 保存对话框中的默认文件名 */
  defaultFileName: string
}

/** 导出关系图 PNG 的结果 */
export interface ExportRelationsImageResult {
  canceled: boolean
  filePath?: string
  error?: string
}

/** 生成关系图节点 id：由设定条目 id 派生，保证同一版本内唯一 */
export function makeRelationNodeId(entityId: string): string {
  return `node_${entityId}`
}

/** 生成版本 id */
export function generateRelationVersionId(): string {
  return `relver_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
}

/** 生成连线 id */
export function generateRelationEdgeId(): string {
  return `reledge_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
}

/** 创建空版本 */
export function createRelationVersion(name: string, chapterId?: string): RelationVersion {
  const now = Date.now()
  return {
    id: generateRelationVersionId(),
    name,
    chapterId: chapterId || undefined,
    createdAt: now,
    updatedAt: now,
    nodes: [],
    edges: []
  }
}

/** 创建默认关系图文件：首次打开时包含一个空白的“初始版本” */
export function createEmptyRelationsFile(): RelationsFile {
  const initial = createRelationVersion('初始版本')
  return {
    version: RELATIONS_FILE_VERSION,
    versions: [initial],
    activeVersionId: initial.id
  }
}

/**
 * 基于现有版本创建快照：复制节点与连线，连线重新生成 id，避免跨版本重复。
 * 节点 id 保持稳定（同一设定在同一版本内仍是同一节点）。
 */
export function cloneVersionSnapshot(
  source: RelationVersion,
  name: string,
  chapterId?: string
): RelationVersion {
  const now = Date.now()
  return {
    id: generateRelationVersionId(),
    name,
    chapterId: chapterId || undefined,
    createdAt: now,
    updatedAt: now,
    nodes: source.nodes.map((node) => ({ ...node })),
    edges: source.edges.map((edge) => ({ ...edge, id: generateRelationEdgeId() }))
  }
}

/** 校验方向值，非法值回退为单向 */
function normalizeDirection(value: unknown): RelationDirection {
  return value === 'backward' || value === 'both' || value === 'forward'
    ? value
    : 'forward'
}

/**
 * 把任意读取结果规范化为可用的 RelationsFile。
 * 会丢弃自环、端点缺失的连线，并对重复 id 去重。
 */
export function normalizeRelationsFile(raw: unknown): RelationsFile {
  if (!raw || typeof raw !== 'object') return createEmptyRelationsFile()

  const data = raw as Partial<RelationsFile>
  const rawVersions = Array.isArray(data.versions) ? data.versions : []
  const versions: RelationVersion[] = []
  const seenVersionIds = new Set<string>()

  for (const rawVersion of rawVersions) {
    if (!rawVersion || typeof rawVersion !== 'object') continue
    const version = rawVersion as Partial<RelationVersion>

    // 版本 id 缺失或重复时重新生成，保证唯一
    let versionId =
      typeof version.id === 'string' && version.id.trim() ? version.id.trim() : ''
    if (!versionId || seenVersionIds.has(versionId)) {
      versionId = generateRelationVersionId()
    }
    seenVersionIds.add(versionId)

    const now = Date.now()
    const nodes: RelationNode[] = []
    const seenNodeIds = new Set<string>()
    const rawNodes = Array.isArray(version.nodes) ? version.nodes : []

    for (const rawNode of rawNodes) {
      if (!rawNode || typeof rawNode !== 'object') continue
      const node = rawNode as Partial<RelationNode>
      if (typeof node.entityId !== 'string' || !node.entityId.trim()) continue

      // 节点 id 固定由条目 id 派生；旧数据缺失时自动补齐
      const nodeId =
        typeof node.id === 'string' && node.id.trim()
          ? node.id.trim()
          : makeRelationNodeId(node.entityId.trim())
      if (seenNodeIds.has(nodeId)) continue
      seenNodeIds.add(nodeId)

      nodes.push({
        id: nodeId,
        entityId: node.entityId.trim(),
        x: typeof node.x === 'number' && Number.isFinite(node.x) ? node.x : 0,
        y: typeof node.y === 'number' && Number.isFinite(node.y) ? node.y : 0
      })
    }

    const edges: RelationEdge[] = []
    const seenEdgeIds = new Set<string>()
    const rawEdges = Array.isArray(version.edges) ? version.edges : []

    for (const rawEdge of rawEdges) {
      if (!rawEdge || typeof rawEdge !== 'object') continue
      const edge = rawEdge as Partial<RelationEdge>
      if (typeof edge.source !== 'string' || typeof edge.target !== 'string') continue
      // 丢弃自环与端点缺失的连线，避免渲染层出现悬空边
      if (edge.source === edge.target) continue
      if (!seenNodeIds.has(edge.source) || !seenNodeIds.has(edge.target)) continue

      let edgeId = typeof edge.id === 'string' && edge.id.trim() ? edge.id.trim() : ''
      if (!edgeId || seenEdgeIds.has(edgeId)) {
        edgeId = generateRelationEdgeId()
      }
      seenEdgeIds.add(edgeId)

      edges.push({
        id: edgeId,
        source: edge.source,
        target: edge.target,
        // 连接柄统一规范化为 s-<边> / t-<边>，旧数据缺失时回退默认左右连接
        sourceHandle: toRelationSourceHandle(edge.sourceHandle),
        targetHandle: toRelationTargetHandle(edge.targetHandle),
        label: typeof edge.label === 'string' ? edge.label : '',
        description: typeof edge.description === 'string' ? edge.description : '',
        direction: normalizeDirection(edge.direction)
      })
    }

    versions.push({
      id: versionId,
      name:
        typeof version.name === 'string' && version.name.trim()
          ? version.name.trim()
          : `版本 ${versions.length + 1}`,
      chapterId:
        typeof version.chapterId === 'string' && version.chapterId.trim()
          ? version.chapterId.trim()
          : undefined,
      createdAt: typeof version.createdAt === 'number' ? version.createdAt : now,
      updatedAt: typeof version.updatedAt === 'number' ? version.updatedAt : now,
      nodes,
      edges
    })
  }

  // 文件存在但没有任何合法版本时，补一个初始版本，避免界面空白
  if (versions.length === 0) {
    const initial = createRelationVersion('初始版本')
    return {
      version: RELATIONS_FILE_VERSION,
      versions: [initial],
      activeVersionId: initial.id
    }
  }

  const activeVersionId = versions.some((version) => version.id === data.activeVersionId)
    ? data.activeVersionId
    : versions[0].id

  return {
    version: RELATIONS_FILE_VERSION,
    versions,
    activeVersionId
  }
}

/**
 * 为指定章节选择关系图版本。
 * 优先级：精确绑定章节 → 最近的前序章节版本 → 最近更新的版本。
 * orderedChapterIds 为小说章节的完整顺序（用于判断“前序”）。
 */
export function selectVersionForChapter(
  file: RelationsFile,
  chapterId: string | null | undefined,
  orderedChapterIds: string[]
): RelationVersion | null {
  if (file.versions.length === 0) return null

  const latest = [...file.versions].sort((a, b) => b.updatedAt - a.updatedAt)[0]

  if (!chapterId) return latest

  // 1. 精确匹配
  const exact = file.versions
    .filter((version) => version.chapterId === chapterId)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (exact) return exact

  // 2. 当前章节之前最近的绑定版本
  const currentIndex = orderedChapterIds.indexOf(chapterId)
  if (currentIndex >= 0) {
    let best: RelationVersion | null = null
    let bestIndex = -1
    for (const version of file.versions) {
      if (!version.chapterId) continue
      const index = orderedChapterIds.indexOf(version.chapterId)
      if (index < 0 || index >= currentIndex) continue
      if (index > bestIndex || (index === bestIndex && best && version.updatedAt > best.updatedAt)) {
        best = version
        bestIndex = index
      }
    }
    if (best) return best
  }

  // 3. 回退到最近更新的版本
  return latest
}
