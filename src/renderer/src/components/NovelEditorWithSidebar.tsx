import {
  DragEvent,
  JSX,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  useState,
  useEffect,
  useMemo,
  useRef,
  useImperativeHandle,
  forwardRef,
  useCallback
} from 'react'
import { message } from './notifications'
import { ModalDialog } from './ModalDialog'
import {
  SettingOutlined,
  SearchOutlined,
  LoadingOutlined,
  FolderOutlined,
  FolderOpenOutlined,
  FolderPlusOutlined,
  FileTextOutlined,
  PlusOutlined,
  ExportOutlined,
  MoreOutlined,
  ApartmentOutlined,
  ProfileOutlined,
  MenuOutlined
} from './icons'
import {
  ChapterInfo,
  ChapterFile,
  VolumeInfo,
  formatChapterNumber,
  getFlatChapterList,
  getNextChapterNumber,
  normalizeChapterNumbering
} from '../types/novel'
import type { ExportFormat } from '../../../utils/novel-export'
import { NovelEditor, NovelEditorHandle } from './NovelEditor'
import { NovelOutlineDrawer } from './NovelOutlineDrawer'
import { RelationsView } from './relations/RelationsView'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import { loadPanelWidth, savePanelWidth, shouldUseChapterDrawer } from '../utils/panel-width'
import { clampPaneWidth } from '../utils/layout-width'
import { clampContextMenuPosition } from '../utils/context-menu-position'
import { useContainerWidth } from '../hooks/use-container-width'

/** 章节面板的默认、最小与最大宽度（像素） */
const SIDEBAR_DEFAULT_WIDTH = 320
const SIDEBAR_MIN_WIDTH = 240
const SIDEBAR_MAX_WIDTH = 560
/** 正文编辑器至少保留的宽度，窗口变窄时优先压缩章节面板 */
const EDITOR_MIN_WIDTH = 360

interface NovelEditorWithSidebarProps {
  novelPath: string
  chapterFilePath: string
  chapterData: ChapterFile
  onChapterSelect: (chapter: ChapterInfo) => void
  onChapterDataChange: (data: ChapterFile) => void
  onSaveChapter: (chapterId: string, content: string) => Promise<boolean>
  loadedContents: Map<string, string>
  onOpenSettings?: () => void
  /** 把编辑器的未保存状态上报给 Tab 层，用于关闭前保护 */
  onDirtyChange?: (dirty: boolean) => void
}

/** 弹窗类型：新建/重命名卷与章节 */
type DialogState =
  | { type: 'newVolume' }
  | { type: 'newChapter'; volumeId: string }
  | { type: 'renameVolume'; volumeId: string }
  | { type: 'renameChapter'; chapterId: string }
  | null

/** 暴露给上层（顶部菜单、快捷键）的方法：查询未保存状态、触发保存、导出整本小说 */
export interface NovelSidebarHandle {
  isDirty: () => boolean
  save: () => Promise<boolean>
  exportNovel: (format: ExportFormat) => Promise<void>
  /** 向当前章节光标处插入文本；编辑器未就绪时返回 false */
  insertText: (text: string) => boolean
  /** 读取当前章节正文 */
  getContent: () => string
  /** 以弹窗方式打开本书关系图 */
  openRelations: () => void
}

/** 生成卷/章节的唯一 id（与主进程 addChapter 的格式保持一致） */
const generateId = (prefix: string): string =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`

/**
 * 新建章节的默认所属卷：优先最后一个卷（写作惯性通常在末卷续写）。
 */
export function pickDefaultNewChapterVolumeId(volumes: Pick<VolumeInfo, 'id'>[]): string | null {
  return volumes.length > 0 ? volumes[volumes.length - 1].id : null
}

export const NovelEditorWithSidebar = forwardRef<NovelSidebarHandle, NovelEditorWithSidebarProps>(
  (props, ref): JSX.Element => {
    const [searchText, setSearchText] = useState('')
    // 默认选中小说记录的上次阅读章节
    const [selectedChapterId, setSelectedChapterId] = useState<string | null>(
      () => props.chapterData.currentChapterId ?? null
    )
    // 弹窗状态与输入值
    const [dialog, setDialog] = useState<DialogState>(null)
    const [dialogValue, setDialogValue] = useState('')
    const [dialogDefaultTitle, setDialogDefaultTitle] = useState('')
    const [dialogLoading, setDialogLoading] = useState(false)
    const [pendingChapter, setPendingChapter] = useState<ChapterInfo | null>(null)
    // 编辑器句柄：切换章节前用于查询/触发保存
    const editorRef = useRef<NovelEditorHandle>(null)
    // 导出进行中状态：避免重复点击
    const [exporting, setExporting] = useState(false)
    // 当前展开的卷：控制树展开状态并切换卷标题的文件夹图标
    const [expandedVolumeKeys, setExpandedVolumeKeys] = useState<string[]>([])
    // 大纲抽屉：是否打开，以及打开时定位的卷（null 表示总大纲）
    const [outlineOpen, setOutlineOpen] = useState(false)
    const [outlineVolumeId, setOutlineVolumeId] = useState<string | null>(null)
    // 关系图弹窗：代替旧的关系图 Tab
    const [relationsOpen, setRelationsOpen] = useState(false)
    // 分栏容器宽度：用于窗口变窄时限制章节面板的最大宽度
    const [splitterRef, containerWidth] = useContainerWidth<HTMLDivElement>()
    const [sidebarWidth, setSidebarWidth] = useState(() =>
      loadPanelWidth(
        LocalStorageKeys.NOVEL_SIDEBAR_WIDTH,
        SIDEBAR_DEFAULT_WIDTH,
        SIDEBAR_MIN_WIDTH,
        SIDEBAR_MAX_WIDTH
      )
    )
    const sidebarResizeStart = useRef<{ x: number; width: number } | null>(null)
    // 窗口内容区低于 720px 时收起章节树，并用抽屉承载原有面板
    const [chapterDrawerOpen, setChapterDrawerOpen] = useState(false)
    const [narrowLayout, setNarrowLayout] = useState(() =>
      typeof window === 'undefined'
        ? false
        : shouldUseChapterDrawer(window.innerWidth, containerWidth ?? undefined)
    )
    // 卷/章节树右键菜单：与“…”下拉共享同一组菜单项
    const [treeContextMenu, setTreeContextMenu] = useState<{
      x: number
      y: number
      items: JSX.Element[]
    } | null>(null)
    const treeContextMenuRef = useRef<HTMLUListElement>(null)

    useEffect(() => {
      if (!treeContextMenu) return
      const close = (): void => setTreeContextMenu(null)
      const handleOutsidePointer = (event: MouseEvent): void => {
        if (
          treeContextMenuRef.current &&
          !treeContextMenuRef.current.contains(event.target as Node)
        ) {
          close()
        }
      }
      const handleKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') close()
      }
      document.addEventListener('mousedown', handleOutsidePointer)
      window.addEventListener('keydown', handleKeyDown)
      window.addEventListener('resize', close)
      document.addEventListener('scroll', close, true)
      return () => {
        document.removeEventListener('mousedown', handleOutsidePointer)
        window.removeEventListener('keydown', handleKeyDown)
        window.removeEventListener('resize', close)
        document.removeEventListener('scroll', close, true)
      }
    }, [treeContextMenu])

    useEffect(() => {
      const handleResize = (): void => {
        const nextNarrow = shouldUseChapterDrawer(window.innerWidth, containerWidth ?? undefined)
        setNarrowLayout(nextNarrow)
        if (!nextNarrow) setChapterDrawerOpen(false)
      }
      handleResize()
      window.addEventListener('resize', handleResize)
      return () => window.removeEventListener('resize', handleResize)
    }, [containerWidth])
    // 按容器实际可用宽度钳制渲染宽度：极窄时优先保证正文可读
    const renderedSidebarWidth = clampPaneWidth({
      desired: sidebarWidth,
      containerWidth,
      minWidth: SIDEBAR_MIN_WIDTH,
      maxWidth: SIDEBAR_MAX_WIDTH,
      otherPaneMinWidth: EDITOR_MIN_WIDTH
    })

    /** 切换单个卷的展开状态：点击卷标题与左侧箭头共用 */
    const toggleVolume = (volumeId: string): void => {
      setExpandedVolumeKeys((prev) =>
        prev.includes(volumeId) ? prev.filter((id) => id !== volumeId) : [...prev, volumeId]
      )
    }

    // 章节 -> 所属卷 的映射，供树节点渲染与操作使用
    const volumeOfChapter = useMemo(() => {
      const map = new Map<string, VolumeInfo>()
      props.chapterData.volumes.forEach((volume) => {
        volume.chapters.forEach((chapter) => map.set(chapter.id, volume))
      })
      return map
    }, [props.chapterData])

    // 过滤章节
    const filteredChapters = useMemo(() => {
      const allChapters = getFlatChapterList(props.chapterData)
      if (!searchText.trim()) {
        return allChapters
      }
      const lowerSearch = searchText.toLowerCase()
      return allChapters.filter((c) => c.title.toLowerCase().includes(lowerSearch))
    }, [props.chapterData, searchText])

    // 搜索时自动展开包含匹配章节的卷，避免结果被折叠隐藏
    useEffect(() => {
      const keyword = searchText.trim()
      if (!keyword) return
      const matchedIds = new Set(filteredChapters.map((chapter) => chapter.id))
      const volumeIds = props.chapterData.volumes
        .filter((volume) => volume.chapters.some((chapter) => matchedIds.has(chapter.id)))
        .map((volume) => volume.id)
      if (volumeIds.length === 0) return
      setExpandedVolumeKeys((prev) => Array.from(new Set([...prev, ...volumeIds])))
    }, [searchText, filteredChapters, props.chapterData.volumes])

    // 获取当前选中的章节
    const currentChapter = useMemo(() => {
      if (!selectedChapterId) return null
      return getFlatChapterList(props.chapterData).find((c) => c.id === selectedChapterId) || null
    }, [props.chapterData, selectedChapterId])

    // 实际切换章节（不做未保存检查）
    const doSelectChapter = (chapter: ChapterInfo): void => {
      setSelectedChapterId(chapter.id)
      setChapterDrawerOpen(false)
      props.onChapterSelect(chapter)
    }

    // 切换章节：若当前章节有未保存修改，先询问
    const handleSelectChapter = (chapter: ChapterInfo): void => {
      if (chapter.id === selectedChapterId) return

      if (!editorRef.current?.isDirty()) {
        doSelectChapter(chapter)
        return
      }

      setPendingChapter(chapter)
    }

    // 处理树节点选择
    const handleTreeSelect = (key: string): void => {
      // 点击卷标题：展开/收起，不改变当前编辑的章节
      if (props.chapterData.volumes.some((volume) => volume.id === key)) {
        toggleVolume(key)
        return
      }

      const chapter = getFlatChapterList(props.chapterData).find((c) => c.id === key)
      if (chapter) {
        handleSelectChapter(chapter)
      }
    }

    // 打开弹窗并预填名称
    const openDialog = (state: DialogState, initialValue = ''): void => {
      setDialog(state)
      setDialogValue(initialValue)
      setDialogDefaultTitle(initialValue)
    }

    // 计算下一个章节文件名（沿用 chapter-001.md 的命名规则）
    const buildChapterFileName = (): string => {
      const numbers = getFlatChapterList(props.chapterData)
        .map((c) => /^chapter-(\d+)/.exec(c.file)?.[1])
        .filter((n): n is string => Boolean(n))
        .map(Number)
      const next = (numbers.length ? Math.max(...numbers) : 0) + 1
      return `chapter-${String(next).padStart(3, '0')}.md`
    }

    // 更新章节数据并交给上层持久化到 .chapter
    const updateChapterData = (mutate: (data: ChapterFile) => void): void => {
      const next = structuredClone(props.chapterData)
      mutate(next)
      props.onChapterDataChange(next)
    }

    // 新建章节
    const handleCreateChapter = async (volumeId: string, title: string): Promise<void> => {
      const fileName = buildChapterFileName()
      const filePath = `${props.novelPath}/${fileName}`

      try {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        await window.api.saveFile(filePath, `# ${title}\n\n`)
      } catch (error) {
        message.error('创建章节文件失败')
        console.error(error)
        return
      }

      const chapter: ChapterInfo = { id: generateId('ch'), title, file: fileName }
      updateChapterData((data) => {
        const volume = data.volumes.find((v) => v.id === volumeId)
        if (volume) {
          volume.chapters.push(chapter)
        }
        data.currentChapterId = chapter.id
      })

      // 自动展开所属卷，确保新章节在树中可见
      setExpandedVolumeKeys((prev) => (prev.includes(volumeId) ? prev : [...prev, volumeId]))
      // 直接选中新建的章节
      setSelectedChapterId(chapter.id)
      props.onChapterSelect(chapter)
      message.success('章节已创建')
    }

    // 删除章节（同时删除章节文件）
    const handleDeleteChapter = (chapter: ChapterInfo): void => {
      if (!window.confirm(`确定删除「${chapter.title}」吗？章节文件将一并删除，且不可恢复。`))
        return
      void (async () => {
        try {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          await window.api.deletePath(`${props.novelPath}/${chapter.file}`)
        } catch (error) {
          message.error('删除章节文件失败')
          console.error(error)
          return
        }

        updateChapterData((data) => {
          data.volumes.forEach((volume) => {
            volume.chapters = volume.chapters.filter((c) => c.id !== chapter.id)
          })
          if (data.currentChapterId === chapter.id) {
            data.currentChapterId = undefined
          }
        })

        if (selectedChapterId === chapter.id) {
          setSelectedChapterId(null)
        }
        message.success('章节已删除')
      })()
    }

    // 删除卷（卷内章节及其文件一并删除）
    const handleDeleteVolume = (volume: VolumeInfo): void => {
      const confirmation =
        volume.chapters.length > 0
          ? `「${volume.title}」包含 ${volume.chapters.length} 个章节，删除后章节文件也会一并删除，且不可恢复。确定继续吗？`
          : `确定删除「${volume.title}」吗？`
      if (!window.confirm(confirmation)) return
      void (async () => {
        // 逐个删除卷内章节文件，失败时仅提示，不阻塞元数据更新
        for (const chapter of volume.chapters) {
          try {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await window.api.deletePath(`${props.novelPath}/${chapter.file}`)
          } catch (error) {
            console.error('删除章节文件失败:', chapter.file, error)
          }
        }

        updateChapterData((data) => {
          data.volumes = data.volumes.filter((v) => v.id !== volume.id)
          if (
            data.currentChapterId &&
            volume.chapters.some((c) => c.id === data.currentChapterId)
          ) {
            data.currentChapterId = undefined
          }
        })

        if (selectedChapterId && volume.chapters.some((c) => c.id === selectedChapterId)) {
          setSelectedChapterId(null)
        }
        message.success('卷已删除')
      })()
    }

    // 移动章节（同卷内上移/下移）
    const handleMoveChapter = (chapterId: string, direction: -1 | 1): void => {
      const volume = volumeOfChapter.get(chapterId)
      if (!volume) return

      const index = volume.chapters.findIndex((c) => c.id === chapterId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= volume.chapters.length) return

      updateChapterData((data) => {
        const targetVolume = data.volumes.find((v) => v.id === volume.id)
        if (!targetVolume) return
        const [moved] = targetVolume.chapters.splice(index, 1)
        targetVolume.chapters.splice(target, 0, moved)
      })
    }

    // 移动卷（上移/下移）
    const handleMoveVolume = (volumeId: string, direction: -1 | 1): void => {
      const index = props.chapterData.volumes.findIndex((v) => v.id === volumeId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= props.chapterData.volumes.length) return

      updateChapterData((data) => {
        const [moved] = data.volumes.splice(index, 1)
        data.volumes.splice(target, 0, moved)
      })
    }

    // 把章节移动到另一个卷（追加到目标卷末尾）
    const handleMoveChapterToVolume = (chapterId: string, targetVolumeId: string): void => {
      const sourceVolume = volumeOfChapter.get(chapterId)
      if (!sourceVolume || sourceVolume.id === targetVolumeId) return

      updateChapterData((data) => {
        const source = data.volumes.find((v) => v.id === sourceVolume.id)
        const target = data.volumes.find((v) => v.id === targetVolumeId)
        if (!source || !target) return

        const index = source.chapters.findIndex((c) => c.id === chapterId)
        if (index < 0) return
        const [moved] = source.chapters.splice(index, 1)
        target.chapters.push(moved)
      })
      message.success('章节已移动到目标卷')
    }

    // 树拖拽：章节支持同卷排序、跨卷移动，卷支持排序
    const handleTreeDrop = (
      dragKey: string,
      dropKey: string,
      place: 'before' | 'after' | 'inside'
    ): void => {
      if (dragKey === dropKey) return

      const draggedVolume = props.chapterData.volumes.find((v) => v.id === dragKey)
      const draggedChapterVolume = volumeOfChapter.get(dragKey)

      // 卷拖拽：只允许卷与卷之间排序
      if (draggedVolume) {
        const targetVolume = props.chapterData.volumes.find((v) => v.id === dropKey)
        if (!targetVolume) return

        updateChapterData((data) => {
          const fromIndex = data.volumes.findIndex((v) => v.id === dragKey)
          if (fromIndex < 0) return
          const [moved] = data.volumes.splice(fromIndex, 1)
          const targetIndex = data.volumes.findIndex((v) => v.id === dropKey)
          if (targetIndex < 0) return
          const insertIndex = place === 'before' ? targetIndex : targetIndex + 1
          data.volumes.splice(insertIndex, 0, moved)
        })
        return
      }

      if (!draggedChapterVolume) return

      // 章节拖到卷节点：追加到该卷末尾；拖到章节：按相对位置插入
      const targetChapterVolume = volumeOfChapter.get(dropKey)
      const targetVolume = props.chapterData.volumes.find(
        (v) => v.id === (targetChapterVolume?.id ?? dropKey)
      )
      if (!targetVolume) return

      updateChapterData((data) => {
        const source = data.volumes.find((v) => v.id === draggedChapterVolume.id)
        const target = data.volumes.find((v) => v.id === targetVolume.id)
        if (!source || !target) return

        const sourceIndex = source.chapters.findIndex((c) => c.id === dragKey)
        if (sourceIndex < 0) return
        const [moved] = source.chapters.splice(sourceIndex, 1)

        // 拖到卷标题上：直接放到卷末
        if (!targetChapterVolume || place === 'inside') {
          target.chapters.push(moved)
          return
        }

        const targetIndex = target.chapters.findIndex((c) => c.id === dropKey)
        if (targetIndex < 0) {
          target.chapters.push(moved)
          return
        }

        let insertIndex = targetIndex
        if (place === 'after') insertIndex += 1
        // 同卷内先删除再插入时，目标索引需要修正
        if (source.id === target.id && sourceIndex < insertIndex) insertIndex -= 1
        target.chapters.splice(insertIndex, 0, moved)
      })
    }

    const buildNewChapterTitle = (volumeId: string): string => {
      const numbering = normalizeChapterNumbering(props.chapterData.chapterNumbering)
      const number = getNextChapterNumber(numbering, props.chapterData, volumeId)
      return formatChapterNumber(number, numbering.format, numbering.template)
    }

    // 打开“新建章节”弹窗：优先使用最后一个卷（写作惯性通常在末卷续写）
    const handleQuickAddChapter = (): void => {
      const volumeId = pickDefaultNewChapterVolumeId(props.chapterData.volumes)
      if (!volumeId) {
        openDialog({ type: 'newVolume' })
        return
      }
      openDialog({ type: 'newChapter', volumeId }, buildNewChapterTitle(volumeId))
    }

    // 弹窗确认：按类型分派到对应操作
    const handleDialogOk = async (): Promise<void> => {
      const title = dialogValue.trim()
      if (!dialog) return
      if (!title) {
        message.warning('名称不能为空')
        return
      }

      setDialogLoading(true)
      try {
        switch (dialog.type) {
          case 'newVolume': {
            // 先生成 id，创建后立即展开新卷
            const volumeId = generateId('vol')
            updateChapterData((data) => {
              data.volumes.push({ id: volumeId, title, chapters: [] })
            })
            setExpandedVolumeKeys((prev) => [...prev, volumeId])
            break
          }
          case 'newChapter':
            await handleCreateChapter(dialog.volumeId, title)
            break
          case 'renameVolume':
            updateChapterData((data) => {
              const volume = data.volumes.find((v) => v.id === dialog.volumeId)
              if (volume) volume.title = title
            })
            break
          case 'renameChapter':
            updateChapterData((data) => {
              data.volumes.forEach((volume) => {
                const chapter = volume.chapters.find((c) => c.id === dialog.chapterId)
                if (chapter) chapter.title = title
              })
            })
            break
        }
        setDialog(null)
      } finally {
        setDialogLoading(false)
      }
    }

    // 导出整本小说：先保存未保存内容，再批量读取章节交给主进程生成并写盘
    const handleExport = useCallback(
      async (format: ExportFormat): Promise<void> => {
        // 当前章节有未保存修改时先保存，保证导出内容与编辑器一致
        if (editorRef.current?.isDirty()) {
          const saved = await editorRef.current.save()
          if (!saved) {
            message.error('保存当前章节失败，已取消导出')
            return
          }
        }

        setExporting(true)
        try {
          const chapterInfos = getFlatChapterList(props.chapterData)
          // 批量读取章节正文；个别文件缺失时按空内容处理
          const contents = await window.api.readChapters(
            chapterInfos.map((chapter) => ({ file: chapter.file, novelPath: props.novelPath }))
          )
          const contentMap = new Map(contents.map((item) => [item.file, item.content]))

          const result = await window.api.exportNovel({
            novelName: props.chapterData.name,
            author: props.chapterData.author,
            description: props.chapterData.description,
            format,
            volumes: props.chapterData.volumes.map((volume) => ({
              title: volume.title,
              chapters: volume.chapters.map((chapter) => ({
                title: chapter.title,
                content: contentMap.get(chapter.file) ?? ''
              }))
            }))
          })

          if (result.canceled) return
          if (result.success) {
            message.success(`已导出：${result.filePath}`)
          } else {
            message.error(result.error ? `导出失败：${result.error}` : '导出失败')
          }
        } catch (error) {
          message.error('导出失败')
          console.error(error)
        } finally {
          setExporting(false)
        }
      },
      [props.chapterData, props.novelPath]
    )

    // 暴露给上层（顶部菜单、快捷键、底部工具）的能力：查询脏状态、保存、导出整本小说、插入文本
    useImperativeHandle(
      ref,
      () => ({
        isDirty: () => editorRef.current?.isDirty() ?? false,
        save: () => editorRef.current?.save() ?? Promise.resolve(true),
        exportNovel: handleExport,
        insertText: (text: string): boolean => editorRef.current?.insertText(text) ?? false,
        getContent: (): string => editorRef.current?.getContent() ?? '',
        openRelations: (): void => setRelationsOpen(true)
      }),
      [handleExport]
    )

    const visibleIds = new Set(filteredChapters.map((chapter) => chapter.id))
    const isSearching = searchText.trim().length > 0
    const handleDropOnNode = (
      event: DragEvent<HTMLDivElement>,
      dropKey: string,
      nodeType: 'volume' | 'chapter'
    ): void => {
      event.preventDefault()
      const dragKey = event.dataTransfer.getData('text/plain')
      const rect = event.currentTarget.getBoundingClientRect()
      const ratio = (event.clientY - rect.top) / rect.height
      const place =
        nodeType === 'volume' && ratio > 0.25 && ratio < 0.75
          ? 'inside'
          : ratio < 0.5
            ? 'before'
            : 'after'
      handleTreeDrop(dragKey, dropKey, place)
    }

    const buildVolumeMenuItems = (volume: VolumeInfo): JSX.Element[] => {
      const index = props.chapterData.volumes.findIndex((item) => item.id === volume.id)
      return [
        <li key="newChapter">
          <button
            type="button"
            onClick={() =>
              openDialog(
                { type: 'newChapter', volumeId: volume.id },
                buildNewChapterTitle(volume.id)
              )
            }
          >
            新建章节
          </button>
        </li>,
        <li key="outline">
          <button
            type="button"
            onClick={() => {
              setOutlineVolumeId(volume.id)
              setOutlineOpen(true)
            }}
          >
            编辑大纲
          </button>
        </li>,
        <li key="rename">
          <button
            type="button"
            onClick={() => openDialog({ type: 'renameVolume', volumeId: volume.id }, volume.title)}
          >
            重命名卷
          </button>
        </li>,
        <li key="moveUp">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => handleMoveVolume(volume.id, -1)}
          >
            上移卷
          </button>
        </li>,
        <li key="moveDown">
          <button
            type="button"
            disabled={index === props.chapterData.volumes.length - 1}
            onClick={() => handleMoveVolume(volume.id, 1)}
          >
            下移卷
          </button>
        </li>,
        <li key="delete">
          <button type="button" className="text-error" onClick={() => handleDeleteVolume(volume)}>
            删除卷
          </button>
        </li>
      ]
    }

    const renderVolumeActions = (volume: VolumeInfo): JSX.Element => (
      <details className="dropdown dropdown-end" onClick={(event) => event.stopPropagation()}>
        <summary
          className="btn btn-ghost btn-xs btn-square list-none"
          aria-label={`卷 ${volume.title} 的操作`}
        >
          <MoreOutlined />
        </summary>
        <ul className="menu dropdown-content z-20 w-44 rounded-box border border-base-300 bg-base-100 p-2 shadow-xl">
          {buildVolumeMenuItems(volume)}
        </ul>
      </details>
    )

    const openTreeContextMenu = (event: ReactMouseEvent, items: JSX.Element[]): void => {
      event.preventDefault()
      event.stopPropagation()
      const position = clampContextMenuPosition(
        event.clientX,
        event.clientY,
        window.innerWidth,
        window.innerHeight,
        200,
        260
      )
      setTreeContextMenu({ ...position, items })
    }

    const buildChapterMenuItems = (chapter: ChapterInfo): JSX.Element[] => {
      const volume = volumeOfChapter.get(chapter.id)
      const index = volume?.chapters.findIndex((item) => item.id === chapter.id) ?? -1
      const otherVolumes = props.chapterData.volumes.filter((item) => item.id !== volume?.id)
      return [
        <li key="rename">
          <button
            type="button"
            onClick={() =>
              openDialog({ type: 'renameChapter', chapterId: chapter.id }, chapter.title)
            }
          >
            重命名章节
          </button>
        </li>,
        <li key="moveUp">
          <button
            type="button"
            disabled={index <= 0}
            onClick={() => handleMoveChapter(chapter.id, -1)}
          >
            上移
          </button>
        </li>,
        <li key="moveDown">
          <button
            type="button"
            disabled={!volume || index >= volume.chapters.length - 1}
            onClick={() => handleMoveChapter(chapter.id, 1)}
          >
            下移
          </button>
        </li>,
        ...(otherVolumes.length > 0
          ? [
              <li key="moveToVolume">
                <details>
                  <summary>移动到卷</summary>
                  <ul>
                    {otherVolumes.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleMoveChapterToVolume(chapter.id, item.id)}
                        >
                          {item.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ]
          : []),
        <li key="delete">
          <button type="button" className="text-error" onClick={() => handleDeleteChapter(chapter)}>
            删除章节
          </button>
        </li>
      ]
    }

    const renderChapterActions = (chapter: ChapterInfo): JSX.Element => (
      <details className="dropdown dropdown-end" onClick={(event) => event.stopPropagation()}>
        <summary
          className="btn btn-ghost btn-xs btn-square list-none"
          aria-label={`章节 ${chapter.title} 的操作`}
        >
          <MoreOutlined />
        </summary>
        <ul className="menu dropdown-content z-20 w-48 rounded-box border border-base-300 bg-base-100 p-2 shadow-xl">
          {buildChapterMenuItems(chapter)}
        </ul>
      </details>
    )

    const sidebarContent = (
      <div className="flex h-full min-w-0 flex-col overflow-hidden border-r border-base-300 bg-base-100">
        {/* VSCode 式紧凑图标工具栏：icon-only 按钮，悬停显示名称 */}
        <div
          role="toolbar"
          aria-label="章节面板操作"
          className="flex h-9 shrink-0 items-center gap-1 border-b border-base-300 px-2"
        >
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square text-base-content/70"
            title="小说设置"
            aria-label="小说设置"
            onClick={() => props.onOpenSettings?.()}
          >
            <SettingOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square text-base-content/70"
            title="新建章节"
            aria-label="新建章节"
            onClick={handleQuickAddChapter}
          >
            <PlusOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square text-base-content/70"
            title="新建卷"
            aria-label="新建卷"
            onClick={() => openDialog({ type: 'newVolume' }, '新卷')}
          >
            <FolderPlusOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square text-base-content/70"
            title="关系图"
            aria-label="关系图"
            onClick={() => {
              setChapterDrawerOpen(false)
              setRelationsOpen(true)
            }}
          >
            <ApartmentOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square text-base-content/70"
            title="大纲"
            aria-label="大纲"
            onClick={() => {
              setOutlineVolumeId(null)
              setOutlineOpen(true)
            }}
          >
            <ProfileOutlined />
          </button>
          <span className="min-w-0 flex-1" />
          <details className="dropdown dropdown-end" onClick={(event) => event.stopPropagation()}>
            <summary
              className="btn btn-ghost btn-xs btn-square list-none text-base-content/70"
              title="导出"
              aria-label="导出小说"
            >
              {exporting ? <LoadingOutlined className="animate-spin" /> : <ExportOutlined />}
            </summary>
            <ul className="menu dropdown-content z-20 w-48 rounded-box border border-base-300 bg-base-100 p-2 shadow-xl">
              {(['md', 'txt', 'docx'] as ExportFormat[]).map((format) => (
                <li key={format}>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport(format)}
                  >
                    导出为 {format.toUpperCase()}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </div>

        <div className="p-2 border-b border-base-300">
          <label className="input input-bordered input-sm flex items-center gap-2">
            <SearchOutlined className="text-base-content/50" />
            <input
              type="search"
              className="grow"
              placeholder="搜索章节..."
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
          </label>
        </div>

        <div className="flex-1 overflow-auto p-2">
          {props.chapterData.volumes.length === 0 ? (
            <div className="mt-8 text-center text-sm text-base-content/50">
              暂无章节，点击上方“新建卷”开始
            </div>
          ) : (
            <div role="tree" className="space-y-1">
              {props.chapterData.volumes
                .filter(
                  (volume) =>
                    !isSearching || volume.chapters.some((chapter) => visibleIds.has(chapter.id))
                )
                .map((volume) => {
                  const expanded = expandedVolumeKeys.includes(volume.id)
                  const visibleChapters = volume.chapters.filter((chapter) =>
                    visibleIds.has(chapter.id)
                  )
                  return (
                    <section key={volume.id}>
                      <div
                        className="flex items-center gap-1 rounded hover:bg-base-200"
                        draggable={!isSearching}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData('text/plain', volume.id)
                        }}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => handleDropOnNode(event, volume.id, 'volume')}
                        onContextMenu={(event) =>
                          openTreeContextMenu(event, buildVolumeMenuItems(volume))
                        }
                      >
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-square"
                          aria-label={`${expanded ? '收起' : '展开'}${volume.title}`}
                          onClick={() => toggleVolume(volume.id)}
                        >
                          {expanded ? '⌄' : '›'}
                        </button>
                        <button
                          type="button"
                          role="treeitem"
                          aria-expanded={expanded}
                          className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
                          onClick={() => handleTreeSelect(volume.id)}
                        >
                          {expanded ? (
                            <FolderOpenOutlined className="text-yellow-500" />
                          ) : (
                            <FolderOutlined className="text-yellow-500" />
                          )}
                          <span className="truncate font-medium">{volume.title}</span>
                          <span className="text-xs text-base-content/50">
                            ({volume.chapters.length})
                          </span>
                          {volume.outline?.trim() && (
                            <ProfileOutlined
                              className="text-xs text-cyan-500"
                              title="已填写本卷大纲"
                            />
                          )}
                        </button>
                        {renderVolumeActions(volume)}
                      </div>
                      {expanded && (
                        <div
                          role="group"
                          className="ml-4 space-y-0.5 border-l border-base-300 pl-2"
                        >
                          {visibleChapters.map((chapter) => (
                            <div
                              key={chapter.id}
                              className={`flex items-center gap-1 rounded ${selectedChapterId === chapter.id ? 'bg-primary/10 text-primary' : 'hover:bg-base-200'}`}
                              draggable={!isSearching}
                              onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = 'move'
                                event.dataTransfer.setData('text/plain', chapter.id)
                              }}
                              onDragOver={(event) => event.preventDefault()}
                              onDrop={(event) => handleDropOnNode(event, chapter.id, 'chapter')}
                              onContextMenu={(event) =>
                                openTreeContextMenu(event, buildChapterMenuItems(chapter))
                              }
                            >
                              <button
                                type="button"
                                role="treeitem"
                                aria-selected={selectedChapterId === chapter.id}
                                className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2 text-left text-sm"
                                onClick={() => handleTreeSelect(chapter.id)}
                              >
                                <FileTextOutlined className="shrink-0 text-cyan-500" />
                                <span className="truncate">{chapter.title}</span>
                              </button>
                              {renderChapterActions(chapter)}
                            </div>
                          ))}
                          {!isSearching && visibleChapters.length === 0 && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs w-full justify-start text-base-content/50"
                              onClick={() =>
                                openDialog(
                                  { type: 'newChapter', volumeId: volume.id },
                                  buildNewChapterTitle(volume.id)
                                )
                              }
                            >
                              + 添加章节
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  )
                })}
            </div>
          )}
        </div>

        <div className="p-2 border-t border-base-300 text-xs text-base-content/60 text-center">
          {getFlatChapterList(props.chapterData).length} 个章节 / {props.chapterData.volumes.length}{' '}
          卷
        </div>
      </div>
    )

    // 弹窗标题
    const dialogTitle =
      dialog?.type === 'newVolume'
        ? '新建卷'
        : dialog?.type === 'newChapter'
          ? '新建章节'
          : dialog?.type === 'renameVolume'
            ? '重命名卷'
            : dialog?.type === 'renameChapter'
              ? '重命名章节'
              : ''

    const editorContent = (
      <div className="h-full overflow-hidden">
        {currentChapter ? (
          <NovelEditor
            ref={editorRef}
            novelPath={props.novelPath}
            chapterInfo={currentChapter}
            chapterVolumes={props.chapterData.volumes}
            overallOutline={props.chapterData.outline}
            initialContent={props.loadedContents.get(currentChapter.id)}
            onSave={(content) => props.onSaveChapter(currentChapter.id, content)}
            onContentChange={() => {}}
            onDirtyChange={props.onDirtyChange}
          />
        ) : (
          <div className="h-full flex items-center justify-center text-base-content/50">
            <div className="text-sm text-base-content/50">从左侧选择章节开始编辑</div>
          </div>
        )}
      </div>
    )

    return (
      <div ref={splitterRef} className="relative flex h-full min-w-0 overflow-hidden bg-base-200">
        {!narrowLayout && (
          <>
            <aside className="h-full shrink-0" style={{ width: renderedSidebarWidth }}>
              {sidebarContent}
            </aside>
            <div
              role="separator"
              aria-label="调整章节侧栏宽度"
              aria-orientation="vertical"
              className="w-1 shrink-0 cursor-col-resize bg-base-300 transition-colors hover:bg-primary active:bg-primary"
              onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
                event.currentTarget.setPointerCapture(event.pointerId)
                sidebarResizeStart.current = { x: event.clientX, width: sidebarWidth }
              }}
              onPointerMove={(event: ReactPointerEvent<HTMLDivElement>) => {
                if (!sidebarResizeStart.current) return
                const nextWidth = clampPaneWidth({
                  desired:
                    sidebarResizeStart.current.width + event.clientX - sidebarResizeStart.current.x,
                  containerWidth,
                  minWidth: SIDEBAR_MIN_WIDTH,
                  maxWidth: SIDEBAR_MAX_WIDTH,
                  otherPaneMinWidth: EDITOR_MIN_WIDTH
                })
                setSidebarWidth(nextWidth)
              }}
              onPointerUp={() => {
                if (!sidebarResizeStart.current) return
                savePanelWidth(LocalStorageKeys.NOVEL_SIDEBAR_WIDTH, sidebarWidth)
                sidebarResizeStart.current = null
              }}
              onLostPointerCapture={() => {
                sidebarResizeStart.current = null
              }}
            />
          </>
        )}
        <main className="flex h-full min-w-0 flex-1 flex-col">
          {narrowLayout && (
            <div className="flex h-11 shrink-0 items-center border-b border-base-300 bg-base-100 px-3">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setChapterDrawerOpen(true)}
              >
                <MenuOutlined />
                章节
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1">{editorContent}</div>
        </main>

        {narrowLayout && chapterDrawerOpen && (
          <div className="fixed inset-0 z-40 flex">
            <button
              type="button"
              aria-label="关闭章节面板"
              className="absolute inset-0 bg-black/40"
              onClick={() => setChapterDrawerOpen(false)}
            />
            <aside className="relative z-10 h-full w-[min(360px,90vw)] bg-base-100 shadow-xl">
              <div className="flex h-12 items-center justify-between border-b border-base-300 px-3">
                <h2 className="font-semibold">章节</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="关闭章节面板"
                  onClick={() => setChapterDrawerOpen(false)}
                >
                  ✕
                </button>
              </div>
              <div className="h-[calc(100%-3rem)]">{sidebarContent}</div>
            </aside>
          </div>
        )}

        {/* 大纲抽屉：编辑全书总大纲与各卷独立大纲 */}
        <NovelOutlineDrawer
          open={outlineOpen}
          novelName={props.chapterData.name}
          volumes={props.chapterData.volumes}
          overallOutline={props.chapterData.outline}
          initialVolumeId={outlineVolumeId}
          onClose={() => setOutlineOpen(false)}
          onChange={(volumeId, outline) => {
            updateChapterData((data) => {
              if (volumeId) {
                const volume = data.volumes.find((item) => item.id === volumeId)
                if (volume) volume.outline = outline
                return
              }
              data.outline = outline
            })
          }}
        />

        <ModalDialog
          open={pendingChapter !== null}
          title="有未保存的修改"
          onClose={() => setPendingChapter(null)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPendingChapter(null)}
              >
                继续编辑
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  if (pendingChapter) doSelectChapter(pendingChapter)
                  setPendingChapter(null)
                }}
              >
                放弃修改
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (!pendingChapter) return
                  void editorRef.current?.save().then((saved) => {
                    if (saved === false) return
                    doSelectChapter(pendingChapter)
                    setPendingChapter(null)
                  })
                }}
              >
                保存并切换
              </button>
            </>
          }
        >
          切换章节前是否保存「{currentChapter?.title ?? '当前章节'}」？
        </ModalDialog>

        {/* 新建/重命名弹窗 */}
        <ModalDialog
          open={dialog !== null}
          title={dialogTitle}
          onClose={() => setDialog(null)}
          width={480}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={dialogLoading}
                onClick={() => setDialog(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={dialogLoading}
                onClick={() => void handleDialogOk()}
              >
                {dialogLoading ? '处理中…' : '确定'}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            {/* 新建章节时可选择所属卷，默认当前章节所在卷 */}
            {dialog?.type === 'newChapter' && (
              <div>
                <div className="mb-1 text-xs text-base-content/60">所属卷</div>
                <select
                  className="select select-bordered w-full"
                  value={dialog.volumeId}
                  onChange={(event) => {
                    const volumeId = event.target.value
                    setDialog({ type: 'newChapter', volumeId })
                    if (dialogValue === dialogDefaultTitle) {
                      const nextTitle = buildNewChapterTitle(volumeId)
                      setDialogValue(nextTitle)
                      setDialogDefaultTitle(nextTitle)
                    }
                  }}
                >
                  {props.chapterData.volumes.map((volume) => (
                    <option key={volume.id} value={volume.id}>
                      {volume.title}（{volume.chapters.length} 章）
                    </option>
                  ))}
                </select>
              </div>
            )}
            <input
              className="input input-bordered w-full"
              autoFocus
              value={dialogValue}
              placeholder="请输入名称"
              onChange={(event) => setDialogValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleDialogOk()
              }}
            />
          </div>
        </ModalDialog>

        {/* 卷/章节树右键菜单：与“…”下拉使用同一组菜单项 */}
        {treeContextMenu && (
          <ul
            ref={treeContextMenuRef}
            role="menu"
            className="menu fixed z-[9999] w-48 rounded-box border border-base-300 bg-base-100 p-2 shadow-xl"
            style={{ top: treeContextMenu.y, left: treeContextMenu.x }}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('button')) setTreeContextMenu(null)
            }}
          >
            {treeContextMenu.items}
          </ul>
        )}

        {/* 关系图弹窗：不再占用标签页 */}
        <ModalDialog
          open={relationsOpen}
          title={`关系图 · ${props.chapterData.name}`}
          width={1200}
          bodyClassName="h-[78vh]"
          onClose={() => setRelationsOpen(false)}
        >
          {relationsOpen && (
            <RelationsView
              novelPath={props.novelPath}
              chapterFilePath={props.chapterFilePath}
              novelName={props.chapterData.name}
              initialChapterId={selectedChapterId}
              active
            />
          )}
        </ModalDialog>
      </div>
    )
  }
)

NovelEditorWithSidebar.displayName = 'NovelEditorWithSidebar'
