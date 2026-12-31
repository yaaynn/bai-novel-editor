import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX
} from 'react'
import Icon from '@mdi/react'
import { mdiDownload, mdiGraphOutline, mdiPlus, mdiTarget } from '@mdi/js'
import { message } from '../notifications'
import { ModalDialog } from '../ModalDialog'
import '@xyflow/react/dist/style.css'
import './relations.css'
import {
  cloneVersionSnapshot,
  createEmptyRelationsFile,
  generateRelationEdgeId,
  makeRelationNodeId,
  normalizeRelationsFile,
  selectVersionForChapter,
  toRelationSourceHandle,
  toRelationTargetHandle,
  type RelationEdge,
  type RelationVersion,
  type RelationsFile
} from '../../../../utils/relations'
import type { LoreEntity } from '../../../../utils/lore'
import type { ChapterFile, ChapterInfo } from '../../types/novel'
import { getFlatChapterList } from '../../types/novel'
import { useLore } from '../../providers/LoreProvider'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'
import { LoreDetailModal } from '../LoreDetailModal'
import { RelationsGraph, type RelationsGraphHandle } from './RelationsGraph'
import { AddNodesModal } from './AddNodesModal'
import { RelationEditModal } from './RelationEditModal'
import { VersionModal } from './VersionModal'

interface RelationsViewProps {
  /** 小说目录 */
  novelPath: string
  /** 小说 .chapter 索引文件路径：用于读取章节列表与版本绑定 */
  chapterFilePath: string
  /** 书名：导出图片时用于默认文件名 */
  novelName: string
  /** 打开关系图时所在的章节 */
  initialChapterId?: string | null
  /** 重复点击入口时递增：用于重新定位到对应章节版本 */
  requestNonce?: number
  /** 当前 Tab 是否激活 */
  active: boolean
}

/** 保存状态文案 */
const SAVE_TEXT: Record<string, string> = {
  saving: '保存中…',
  saved: '已保存',
  error: '保存失败'
}

/** 自动整理方向：横向逐行 / 纵向逐列 */
type RelationsLayoutDirection = 'horizontal' | 'vertical'

/** 读取上次使用的整理方向；缺失或异常时回退为左右 */
function loadLayoutDirection(): RelationsLayoutDirection {
  try {
    return localStorage.getItem(LocalStorageKeys.RELATIONS_LAYOUT_DIRECTION) === 'vertical'
      ? 'vertical'
      : 'horizontal'
  } catch {
    return 'horizontal'
  }
}

/** 记住整理方向偏好；存储不可用时仅影响记忆，不影响本次整理 */
function saveLayoutDirection(direction: RelationsLayoutDirection): void {
  try {
    localStorage.setItem(LocalStorageKeys.RELATIONS_LAYOUT_DIRECTION, direction)
  } catch {
    // 忽略本地存储异常
  }
}

/**
 * 关系图 Tab 容器：负责数据加载、版本管理、自动保存与各弹窗编排。
 */
export const RelationsView = (props: RelationsViewProps): JSX.Element => {
  const { novelPath, chapterFilePath, novelName, initialChapterId, requestNonce, active } = props
  const { lore, workspacePath } = useLore()

  // 关系图文件与加载状态
  const [file, setFile] = useState<RelationsFile | null>(null)
  const [loading, setLoading] = useState(true)
  const [corrupt, setCorrupt] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  // 小说章节列表：版本绑定与自动选择使用
  const [chapters, setChapters] = useState<ChapterInfo[]>([])

  // 画布筛选与搜索
  const [query, setQuery] = useState('')
  const [visibleTypeKeys, setVisibleTypeKeys] = useState<string[]>([])
  // 自动整理方向：全局偏好，下次打开关系图沿用
  const [layoutDirection, setLayoutDirection] =
    useState<RelationsLayoutDirection>(loadLayoutDirection)
  // 弹窗状态
  const [addOpen, setAddOpen] = useState(false)
  const [editEdgeId, setEditEdgeId] = useState<string | null>(null)
  const [detailEntityId, setDetailEntityId] = useState<string | null>(null)
  const [versionModal, setVersionModal] = useState<{ open: boolean; mode: 'create' | 'edit' }>({
    open: false,
    mode: 'create'
  })
  const [exporting, setExporting] = useState(false)
  const [deleteVersion, setDeleteVersion] = useState<{ id: string; name: string } | null>(null)
  const versionMenuRef = useRef<HTMLDetailsElement>(null)
  const typeMenuRef = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const closeMenus = (event: PointerEvent): void => {
      for (const menu of [versionMenuRef.current, typeMenuRef.current]) {
        if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
      }
    }
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      for (const menu of [versionMenuRef.current, typeMenuRef.current]) {
        if (menu?.open) {
          menu.open = false
          menu.querySelector('summary')?.focus()
        }
      }
    }
    document.addEventListener('pointerdown', closeMenus)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeMenus)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  // 最新文件引用：供保存回调与卸载清理读取
  const fileRef = useRef<RelationsFile | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  // 防止首次加载时再次触发“按章节定位”逻辑
  const handledNonceRef = useRef(requestNonce ?? 0)
  // 请求序号引用：加载时记录当前值，避免把 requestNonce 放进加载依赖导致重复读盘
  const requestNonceRef = useRef(requestNonce ?? 0)
  requestNonceRef.current = requestNonce ?? 0
  // 初始章节只在打开时读取一次，避免用户手动切版本后被强制拉回
  const initialChapterIdRef = useRef(initialChapterId)
  initialChapterIdRef.current = initialChapterId

  // 画布句柄与导出容器
  const graphRef = useRef<RelationsGraphHandle>(null)
  const graphContainerRef = useRef<HTMLDivElement>(null)

  /** 保存关系图；主进程内部按小说路径串行写入 */
  const persist = useCallback(
    async (data: RelationsFile): Promise<void> => {
      setSaveState('saving')
      try {
        await window.api.saveRelations(novelPath, data)
        setSaveState('saved')
      } catch (error) {
        console.error('保存关系图失败', error)
        setSaveState('error')
        message.error('保存关系图失败')
      }
    },
    [novelPath]
  )

  /**
   * 更新关系图数据。
   * immediate 为 false 时做 400ms 防抖，适合拖拽坐标等高频变化；
   * 结构变化（增删节点/连线、版本操作）传 true 立即保存。
   */
  const updateFile = useCallback(
    (updater: (prev: RelationsFile) => RelationsFile, immediate = true): void => {
      const prev = fileRef.current
      if (!prev) return
      const next = updater(prev)
      if (next === prev) return

      fileRef.current = next
      setFile(next)

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      if (immediate) {
        void persist(next)
      } else {
        saveTimerRef.current = window.setTimeout(() => {
          saveTimerRef.current = null
          const latest = fileRef.current
          if (latest) void persist(latest)
        }, 400)
      }
    },
    [persist]
  )

  /** 更新当前版本内容 */
  const updateActiveVersion = useCallback(
    (updater: (version: RelationVersion) => RelationVersion, immediate = true): void => {
      updateFile((prev) => {
        const versionId = prev.activeVersionId ?? prev.versions[0]?.id
        if (!versionId) return prev
        return {
          ...prev,
          versions: prev.versions.map((version) =>
            version.id === versionId
              ? { ...updater(version), updatedAt: Date.now() }
              : version
          )
        }
      }, immediate)
    },
    [updateFile]
  )

  /** 读取关系图与章节列表 */
  const loadData = useCallback(async (): Promise<void> => {
    setLoading(true)
    setCorrupt(false)
    setFile(null)
    handledNonceRef.current = requestNonceRef.current

    try {
      // 章节读取失败不阻塞关系图，只是无法按章节自动选择版本
      const chapterPromise = chapterFilePath
        ? window.api
            .readFile(chapterFilePath)
            .then((raw) => {
              const data = JSON.parse(raw) as ChapterFile
              return getFlatChapterList(data)
            })
            .catch((error) => {
              console.error('读取章节列表失败', error)
              return [] as ChapterInfo[]
            })
        : Promise.resolve([] as ChapterInfo[])

      const [result, chapterList] = await Promise.all([
        window.api.readRelations(novelPath),
        chapterPromise
      ])

      setChapters(chapterList)

      if (result.corrupt) {
        setCorrupt(true)
        return
      }

      const next = result.data ? normalizeRelationsFile(result.data) : createEmptyRelationsFile()
      const orderedIds = chapterList.map((chapter) => chapter.id)
      const target =
        selectVersionForChapter(next, initialChapterIdRef.current ?? null, orderedIds) ??
        next.versions[0]
      if (target) next.activeVersionId = target.id

      fileRef.current = next
      setFile(next)
    } catch (error) {
      console.error('读取关系图失败', error)
      message.error('读取关系图失败')
    } finally {
      setLoading(false)
    }
  }, [novelPath, chapterFilePath])

  // novelPath 变化或首次挂载时加载
  useEffect(() => {
    void loadData()
  }, [loadData])

  // 卸载时把尚未落盘的防抖修改立即写入（关闭 Tab 时兜底）
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
        const latest = fileRef.current
        if (latest) void window.api.saveRelations(novelPath, latest)
      }
    }
  }, [novelPath])

  // 重复点击“关系图”入口时，按新章节重新选择版本
  useEffect(() => {
    if (!file || loading) return
    const nonce = requestNonce ?? 0
    if (nonce === handledNonceRef.current) return
    handledNonceRef.current = nonce

    const target = selectVersionForChapter(
      file,
      initialChapterIdRef.current ?? null,
      chapters.map((chapter) => chapter.id)
    )
    if (target && target.id !== file.activeVersionId) {
      updateFile((prev) => ({ ...prev, activeVersionId: target.id }), false)
      message.info(`已切换到关系图版本「${target.name}」`)
    }
  }, [requestNonce, file, loading, chapters, updateFile])

  // 当前版本与章节索引
  const activeVersion = useMemo(() => {
    if (!file) return null
    return (
      file.versions.find((version) => version.id === file.activeVersionId) ??
      file.versions[0] ??
      null
    )
  }, [file])

  const chapterTitleById = useMemo(() => {
    const map = new Map<string, string>()
    chapters.forEach((chapter) => map.set(chapter.id, chapter.title))
    return map
  }, [chapters])

  const chapterVersionNames = useMemo(() => {
    const map = new Map<string, string>()
    if (!file) return map
    for (const version of file.versions) {
      if (version.chapterId) map.set(version.chapterId, version.name)
    }
    return map
  }, [file])

  // 编辑中的连线与端点名称
  const editingEdge = useMemo(
    () => activeVersion?.edges.find((edge) => edge.id === editEdgeId) ?? null,
    [activeVersion, editEdgeId]
  )
  const resolveNodeName = useCallback(
    (nodeId: string): string => {
      const node = activeVersion?.nodes.find((item) => item.id === nodeId)
      if (!node) return '未知节点'
      const entity = lore.entities.find((item) => item.id === node.entityId)
      return entity?.name ?? '条目已删除'
    },
    [activeVersion, lore.entities]
  )

  // 连线被删除后自动关闭编辑弹窗
  useEffect(() => {
    if (editEdgeId && !editingEdge) setEditEdgeId(null)
  }, [editEdgeId, editingEdge])

  const detailEntity = useMemo(
    () => lore.entities.find((entity) => entity.id === detailEntityId) ?? null,
    [lore.entities, detailEntityId]
  )

  // 当前版本已有节点对应的设定条目 id
  const existingEntityIds = useMemo(
    () => new Set((activeVersion?.nodes ?? []).map((node) => node.entityId)),
    [activeVersion]
  )

  /** 切换版本 */
  const handleSelectVersion = (versionId: string): void => {
    updateFile((prev) => ({ ...prev, activeVersionId: versionId }), false)
  }

  /** 添加节点：放在现有节点右侧，避免与已有节点重叠 */
  const handleAddNodes = (selected: LoreEntity[]): void => {
    if (!activeVersion) return
    const additions = selected.filter((entity) => !existingEntityIds.has(entity.id))
    if (additions.length === 0) {
      message.info('所选条目已在当前版本中')
      setAddOpen(false)
      return
    }

    const startX =
      activeVersion.nodes.length > 0
        ? Math.max(...activeVersion.nodes.map((node) => node.x)) + 240
        : 0
    const startY =
      activeVersion.nodes.length > 0
        ? Math.min(...activeVersion.nodes.map((node) => node.y))
        : 0

    const newNodes = additions.map((entity, index) => ({
      id: makeRelationNodeId(entity.id),
      entityId: entity.id,
      x: startX + (index % 3) * 220,
      y: startY + Math.floor(index / 3) * 140
    }))

    updateActiveVersion((version) => ({ ...version, nodes: [...version.nodes, ...newNodes] }))
    setAddOpen(false)
    // 等待画布同步后自适应显示新节点
    window.setTimeout(() => graphRef.current?.fitView(), 120)
  }

  /** 拖拽结束：批量更新节点坐标并防抖保存 */
  const handlePositionChange = (positions: { id: string; x: number; y: number }[]): void => {
    if (positions.length === 0) return
    const positionMap = new Map(positions.map((item) => [item.id, item]))
    updateActiveVersion(
      (version) => ({
        ...version,
        nodes: version.nodes.map((node) => {
          const position = positionMap.get(node.id)
          return position ? { ...node, x: position.x, y: position.y } : node
        })
      }),
      false
    )
  }

  /** 新建连线：校验自环、重复后创建，并立即打开编辑弹窗 */
  const handleConnect = (
    source: string,
    target: string,
    sourceHandle?: string | null,
    targetHandle?: string | null
  ): void => {
    if (source === target) {
      message.warning('不能把节点连到自身')
      return
    }
    if (!activeVersion) return
    const duplicated = activeVersion.edges.some(
      (edge) =>
        (edge.source === source && edge.target === target) ||
        (edge.source === target && edge.target === source)
    )
    if (duplicated) {
      message.info('这两个节点之间已有连线')
      return
    }

    const edge: RelationEdge = {
      id: generateRelationEdgeId(),
      source,
      target,
      // 记录用户实际使用的连接柄，保证上下左右连线在重新打开后仍保持方向
      sourceHandle: toRelationSourceHandle(sourceHandle),
      targetHandle: toRelationTargetHandle(targetHandle),
      label: '关系',
      description: '',
      direction: 'forward'
    }
    updateActiveVersion((version) => ({ ...version, edges: [...version.edges, edge] }))
    setEditEdgeId(edge.id)
  }

  /** 删除节点与连线：删除节点时一并清理相连的边 */
  const handleDelete = (payload: { nodeIds: string[]; edgeIds: string[] }): void => {
    const nodeIds = new Set(payload.nodeIds)
    const edgeIds = new Set(payload.edgeIds)
    if (nodeIds.size === 0 && edgeIds.size === 0) return

    updateActiveVersion((version) => ({
      ...version,
      nodes: version.nodes.filter((node) => !nodeIds.has(node.id)),
      edges: version.edges.filter(
        (edge) =>
          !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)
      )
    }))
  }

  /** 保存连线编辑结果 */
  const handleSaveEdge = (patch: Pick<RelationEdge, 'label' | 'description' | 'direction'>): void => {
    if (!editEdgeId) return
    updateActiveVersion((version) => ({
      ...version,
      edges: version.edges.map((edge) => (edge.id === editEdgeId ? { ...edge, ...patch } : edge))
    }))
    setEditEdgeId(null)
  }

  /** 删除当前连线 */
  const handleDeleteEdge = (): void => {
    if (!editEdgeId) return
    const edgeId = editEdgeId
    updateActiveVersion((version) => ({
      ...version,
      edges: version.edges.filter((edge) => edge.id !== edgeId)
    }))
    setEditEdgeId(null)
  }

  /** 双击节点：打开设定详情 */
  const handleNodeDoubleClick = (entityId: string): void => {
    const entity = lore.entities.find((item) => item.id === entityId)
    if (!entity) {
      message.warning('该设定条目已被删除，可在设定库中重新创建后再次添加')
      return
    }
    setDetailEntityId(entityId)
  }

  /** 自动整理布局：按类型分组后按当前方向排列 */
  const handleAutoLayout = (): void => {
    if (!activeVersion || activeVersion.nodes.length === 0) return

    const typeOrder = new Map(lore.types.map((type, index) => [type.key, index]))
    const entityMap = new Map(lore.entities.map((entity) => [entity.id, entity]))
    const sorted = [...activeVersion.nodes].sort((a, b) => {
      const entityA = entityMap.get(a.entityId)
      const entityB = entityMap.get(b.entityId)
      const orderA = typeOrder.get(entityA?.type ?? '') ?? 999
      const orderB = typeOrder.get(entityB?.type ?? '') ?? 999
      if (orderA !== orderB) return orderA - orderB
      return (entityA?.name ?? '').localeCompare(entityB?.name ?? '', 'zh-CN')
    })

    // 近似正方形网格：横向时每行容量为 tracks，纵向时每列容量为 tracks
    const tracks = Math.max(1, Math.ceil(Math.sqrt(sorted.length)))
    const layout = new Map(
      sorted.map((node, index) => [
        node.id,
        layoutDirection === 'vertical'
          ? // 上下布局：自上而下逐列填充，同类型节点保持在同一列
            { x: Math.floor(index / tracks) * 260, y: (index % tracks) * 160 }
          : // 左右布局：从左到右逐行填充，同类型节点保持在同一行
            { x: (index % tracks) * 260, y: Math.floor(index / tracks) * 160 }
      ])
    )

    updateActiveVersion((version) => ({
      ...version,
      nodes: version.nodes.map((node) => {
        const position = layout.get(node.id)
        return position ? { ...node, ...position } : node
      })
    }))
    window.setTimeout(() => graphRef.current?.fitView(), 120)
  }

  /** 新建或编辑版本 */
  const handleVersionConfirm = (payload: { name: string; chapterId?: string }): void => {
    if (!activeVersion) return

    if (versionModal.mode === 'create') {
      const snapshot = cloneVersionSnapshot(activeVersion, payload.name, payload.chapterId)
      updateFile((prev) => ({
        ...prev,
        versions: [...prev.versions, snapshot],
        activeVersionId: snapshot.id
      }))
    } else {
      updateFile((prev) => ({
        ...prev,
        versions: prev.versions.map((version) =>
          version.id === activeVersion.id
            ? {
                ...version,
                name: payload.name,
                chapterId: payload.chapterId,
                updatedAt: Date.now()
              }
            : version
        )
      }))
    }
    setVersionModal({ open: false, mode: 'create' })
  }

  /** 删除当前版本：至少保留一个版本 */
  const handleDeleteVersion = (): void => {
    if (!file || !activeVersion) return
    if (file.versions.length <= 1) {
      message.warning('至少需要保留一个版本')
      return
    }

    setDeleteVersion({ id: activeVersion.id, name: activeVersion.name })
  }

  const confirmDeleteVersion = (): void => {
    if (!deleteVersion) return
    updateFile((prev) => {
      const remaining = prev.versions.filter((version) => version.id !== deleteVersion.id)
      if (remaining.length === 0) return prev
      const nextActive = remaining.some((version) => version.id === prev.activeVersionId)
        ? prev.activeVersionId
        : [...remaining].sort((a, b) => b.updatedAt - a.updatedAt)[0].id
      return { ...prev, versions: remaining, activeVersionId: nextActive }
    })
    setDeleteVersion(null)
  }

  /** 备份损坏文件并重建空关系图 */
  const handleRecover = async (): Promise<void> => {
    try {
      const backupPath = await window.api.recoverRelations(novelPath)
      const empty = createEmptyRelationsFile()
      fileRef.current = empty
      setFile(empty)
      setCorrupt(false)
      await window.api.saveRelations(novelPath, empty)
      setSaveState('saved')
      message.success(
        backupPath ? `原文件已备份到 ${backupPath}` : '关系图已重建'
      )
    } catch (error) {
      console.error('备份关系图失败', error)
      message.error('备份关系图失败')
    }
  }

  /** 导出当前版本为 PNG 并保存到磁盘 */
  const handleExport = async (): Promise<void> => {
    if (!activeVersion || activeVersion.nodes.length === 0) {
      message.warning('当前版本没有可导出的节点')
      return
    }
    setExporting(true)
    try {
      const dataUrl = await graphRef.current?.exportPng()
      if (!dataUrl) {
        message.error('导出图片失败，请稍后重试')
        return
      }
      const result = await window.api.exportRelationsImage({
        dataUrl,
        // 过滤文件名中的非法字符，避免保存对话框把它当作路径
        defaultFileName: `${novelName}-${activeVersion.name}`.replace(/[\\/:*?"<>|]/g, '_') + '.png'
      })
      if (result.canceled) return
      if (result.error) {
        message.error(`导出失败：${result.error}`)
      } else {
        message.success('关系图已导出')
      }
    } catch (error) {
      console.error('导出关系图失败', error)
      message.error('导出关系图失败')
    } finally {
      setExporting(false)
    }
  }

  // 加载中
  if (loading) {
    return (
      <div className='flex h-full items-center justify-center bg-base-100'>
        <span className='loading loading-spinner' role='status' aria-label='正在加载关系图' />
      </div>
    )
  }

  // 文件损坏：提示用户备份，不静默覆盖
  if (corrupt) {
    return (
      <div className='flex h-full items-center justify-center bg-base-100 p-6'>
        <div role='alert' className='alert alert-error max-w-xl'>
          <div>
            <div className='font-semibold'>关系图文件损坏</div>
            <div>{`无法解析 ${novelPath}/.relations.json。为避免覆盖原始数据，已停止自动保存。`}</div>
          </div>
          <button type='button' className='btn btn-error btn-sm' onClick={() => void handleRecover()}>
            备份并重建
          </button>
        </div>
      </div>
    )
  }

  if (!file || !activeVersion) {
    return (
      <div className='flex h-full items-center justify-center bg-base-100 text-sm text-base-content/60'>
        暂无关系图数据
      </div>
    )
  }

  return (
    <div className='flex h-full min-h-0 flex-col bg-base-100'>
      {/* 顶部工具栏：版本、搜索、筛选与操作 */}
      <div className='flex flex-wrap items-center gap-2 border-b border-base-300 px-3 py-2'>
        <Icon path={mdiGraphOutline} size={0.7} className='text-base-content/60' aria-hidden />
        <select
          aria-label='关系图版本'
          className='select select-sm w-56'
          value={activeVersion.id}
          onChange={(event) => handleSelectVersion(event.target.value)}
        >
          {file.versions.map((version) => {
            const chapterTitle = version.chapterId
              ? chapterTitleById.get(version.chapterId) ?? '章节已删除'
              : ''
            return <option key={version.id} value={version.id}>{chapterTitle ? `${version.name} · ${chapterTitle}` : version.name}</option>
          })}
        </select>
        <button type='button' className='btn btn-sm' onClick={() => setVersionModal({ open: true, mode: 'create' })}>
          <Icon path={mdiPlus} size={0.65} aria-hidden />
          新建版本
        </button>
        <details ref={versionMenuRef} className='dropdown'>
          <summary role='button' className='btn btn-sm'>版本操作</summary>
          <ul className='menu dropdown-content z-30 mt-1 w-48 rounded-box bg-base-100 p-2 shadow-lg'>
            <li><button type='button' onClick={() => {
              if (versionMenuRef.current) versionMenuRef.current.open = false
              setVersionModal({ open: true, mode: 'edit' })
            }}>重命名 / 绑定章节</button></li>
            <li><button type='button' className='text-error' onClick={() => {
              if (versionMenuRef.current) versionMenuRef.current.open = false
              handleDeleteVersion()
            }}>删除版本</button></li>
          </ul>
        </details>

        <div className='mx-1 h-4 w-px bg-base-300' />

        <input
          type='search'
          className='input input-sm w-44'
          placeholder='搜索节点'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <details ref={typeMenuRef} className='dropdown'>
          <summary role='button' aria-label='筛选节点类型' className='btn btn-sm w-44 justify-between'>
            {visibleTypeKeys.length === 0 ? '全部类型' : `已选 ${visibleTypeKeys.length} 个类型`}
          </summary>
          <div className='dropdown-content z-30 mt-1 max-h-64 w-44 overflow-auto rounded-box bg-base-100 p-2 shadow-lg'>
            {lore.types.map((type) => (
              <label key={type.key} className='flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200'>
                <input
                  type='checkbox'
                  className='checkbox checkbox-sm'
                  checked={visibleTypeKeys.includes(type.key)}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setVisibleTypeKeys((current) =>
                      checked ? [...current, type.key] : current.filter((key) => key !== type.key)
                    )
                  }}
                />
                <span>{type.label}</span>
              </label>
            ))}
            <button type='button' className='btn btn-ghost btn-xs mt-1' onClick={() => setVisibleTypeKeys([])}>
              清除类型筛选
            </button>
          </div>
        </details>

        <button type='button' className='btn btn-primary btn-sm' onClick={() => setAddOpen(true)}>
          <Icon path={mdiPlus} size={0.65} aria-hidden />
          添加节点
        </button>
        {/* 自动整理方向：左右逐行 / 上下逐列，选择会被记住 */}
        <div className='join' role='group' aria-label='自动整理方向'>
          {([['horizontal', '左右'], ['vertical', '上下']] as const).map(([value, label]) => (
            <button
              key={value}
              type='button'
              className={`btn btn-sm join-item ${layoutDirection === value ? 'btn-active' : ''}`}
              aria-pressed={layoutDirection === value}
              onClick={() => {
                setLayoutDirection(value)
                saveLayoutDirection(value)
              }}
            >{label}</button>
          ))}
        </div>
        <button type='button' className='btn btn-sm' title='按类型分组，并按所选方向重新排列节点' onClick={handleAutoLayout}>
          <Icon path={mdiTarget} size={0.65} aria-hidden />
          自动整理
        </button>
        <button
          type='button'
          className='btn btn-sm'
          disabled={exporting}
          onClick={() => void handleExport()}
        >
          {exporting ? <span className='loading loading-spinner loading-xs' /> : <Icon path={mdiDownload} size={0.65} aria-hidden />}
          导出图片
        </button>

        <span className='ml-auto text-xs text-base-content/60'>
          {SAVE_TEXT[saveState] ?? ''}
        </span>
      </div>

      {/* 画布：key 绑定版本 id，切换版本时重建画布并自动 fitView */}
      <div className='min-h-0 flex-1'>
        <RelationsGraph
          key={activeVersion.id}
          ref={graphRef}
          version={activeVersion}
          entities={lore.entities}
          types={lore.types}
          visibleTypeKeys={visibleTypeKeys}
          query={query}
          active={active}
          containerRef={graphContainerRef}
          onPositionChange={handlePositionChange}
          onConnect={handleConnect}
          onDelete={handleDelete}
          onNodeDoubleClick={handleNodeDoubleClick}
          onEdgeDoubleClick={setEditEdgeId}
        />
      </div>

      {/* 添加节点 */}
      <AddNodesModal
        open={addOpen}
        entities={lore.entities}
        types={lore.types}
        existingEntityIds={existingEntityIds}
        onCancel={() => setAddOpen(false)}
        onConfirm={handleAddNodes}
      />

      {/* 编辑关系 */}
      <RelationEditModal
        open={Boolean(editingEdge)}
        edge={editingEdge}
        sourceName={editingEdge ? resolveNodeName(editingEdge.source) : ''}
        targetName={editingEdge ? resolveNodeName(editingEdge.target) : ''}
        onCancel={() => setEditEdgeId(null)}
        onSave={handleSaveEdge}
        onDelete={handleDeleteEdge}
      />

      {/* 新建 / 编辑版本 */}
      <VersionModal
        open={versionModal.open}
        mode={versionModal.mode}
        chapters={chapters}
        chapterVersionNames={chapterVersionNames}
        defaultName={
          versionModal.mode === 'create'
            ? chapterTitleById.get(initialChapterId ?? '') ??
              `版本 ${file.versions.length + 1}`
            : activeVersion.name
        }
        defaultChapterId={
          versionModal.mode === 'create'
            ? initialChapterId ?? undefined
            : activeVersion.chapterId
        }
        onCancel={() => setVersionModal({ open: false, mode: 'create' })}
        onConfirm={handleVersionConfirm}
      />

      <ModalDialog
        open={Boolean(deleteVersion)}
        title='删除关系图版本'
        onClose={() => setDeleteVersion(null)}
        footer={
          <div className='flex justify-end gap-2'>
            <button type='button' className='btn btn-sm' onClick={() => setDeleteVersion(null)}>取消</button>
            <button type='button' className='btn btn-error btn-sm' onClick={confirmDeleteVersion}>删除</button>
          </div>
        }
      >
        确定删除「{deleteVersion?.name}」吗？该版本的节点与连线将一并删除。
      </ModalDialog>

      {/* 设定详情 */}
      <LoreDetailModal
        open={Boolean(detailEntityId)}
        entity={detailEntity}
        types={lore.types}
        entities={lore.entities}
        workspacePath={workspacePath}
        onClose={() => setDetailEntityId(null)}
      />
    </div>
  )
}
