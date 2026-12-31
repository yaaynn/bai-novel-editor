import {
  JSX,
  useState,
  useEffect,
  useMemo,
  useRef,
  useImperativeHandle,
  forwardRef,
  useCallback,
  type Key
} from 'react'
import { Input, Button, Empty, Tree, Dropdown, Modal, Select, Splitter, Drawer, message } from 'antd'
import {
  SettingOutlined,
  SearchOutlined,
  FolderOutlined,
  FolderOpenOutlined,
  FileTextOutlined,
  PlusOutlined,
  ExportOutlined,
  MoreOutlined,
  ApartmentOutlined,
  ProfileOutlined,
  MenuOutlined
} from '@ant-design/icons'
import type { TreeDataNode, MenuProps, TreeProps } from 'antd'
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
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import { loadPanelWidth, savePanelWidth, shouldUseChapterDrawer } from '../utils/panel-width'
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
  /** 打开本书关系图：传入当前选中章节，用于自动选择对应版本 */
  onOpenRelations?: (chapterId: string | null) => void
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
}

/** 生成卷/章节的唯一 id（与主进程 addChapter 的格式保持一致） */
const generateId = (prefix: string): string =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`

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
  // 编辑器句柄：切换章节前用于查询/触发保存
  const editorRef = useRef<NovelEditorHandle>(null)
  // 导出进行中状态：避免重复点击
  const [exporting, setExporting] = useState(false)
  // 当前展开的卷：控制树展开状态并切换卷标题的文件夹图标
  const [expandedVolumeKeys, setExpandedVolumeKeys] = useState<string[]>([])
  // 大纲抽屉：是否打开，以及打开时定位的卷（null 表示总大纲）
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [outlineVolumeId, setOutlineVolumeId] = useState<string | null>(null)
  // 分栏容器宽度：用于窗口变窄时限制章节面板的最大宽度
  const [splitterRef, containerWidth] = useContainerWidth<HTMLDivElement>()
  // 窗口内容区低于 720px 时收起章节树，并用抽屉承载原有面板
  const [chapterDrawerOpen, setChapterDrawerOpen] = useState(false)
  const [narrowLayout, setNarrowLayout] = useState(() =>
    typeof window === 'undefined'
      ? false
      : shouldUseChapterDrawer(window.innerWidth, containerWidth ?? undefined)
  )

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
  // 通过动态 max 压缩面板：非受控拖拽，避免每帧 setState 造成闪烁
  const maxSidebarWidth =
    containerWidth === null
      ? SIDEBAR_MAX_WIDTH
      : Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, containerWidth - EDITOR_MIN_WIDTH))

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

    Modal.confirm({
      title: '有未保存的修改',
      content: `切换章节前是否保存「${currentChapter?.title ?? '当前章节'}」？`,
      okText: '保存并切换',
      cancelText: '放弃修改',
      onOk: async () => {
        const saved = await editorRef.current?.save()
        // 保存失败时留在当前章节，避免丢内容
        if (saved === false) return Promise.reject(new Error('save failed'))
        doSelectChapter(chapter)
      },
      onCancel: () => doSelectChapter(chapter)
    })
  }

  // 处理树节点选择
  const handleTreeSelect = (selectedKeys: Key[]): void => {
    if (selectedKeys.length === 0) return
    const key = String(selectedKeys[0])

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
    setExpandedVolumeKeys((prev) =>
      prev.includes(volumeId) ? prev : [...prev, volumeId]
    )
    // 直接选中新建的章节
    setSelectedChapterId(chapter.id)
    props.onChapterSelect(chapter)
    message.success('章节已创建')
  }

  // 删除章节（同时删除章节文件）
  const handleDeleteChapter = (chapter: ChapterInfo): void => {
    Modal.confirm({
      title: '删除章节',
      content: `确定删除「${chapter.title}」吗？章节文件将一并删除，且不可恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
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
      }
    })
  }

  // 删除卷（卷内章节及其文件一并删除）
  const handleDeleteVolume = (volume: VolumeInfo): void => {
    Modal.confirm({
      title: '删除卷',
      content:
        volume.chapters.length > 0
          ? `「${volume.title}」包含 ${volume.chapters.length} 个章节，删除后章节文件也会一并删除，且不可恢复。确定继续吗？`
          : `确定删除「${volume.title}」吗？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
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
          if (data.currentChapterId && volume.chapters.some((c) => c.id === data.currentChapterId)) {
            data.currentChapterId = undefined
          }
        })

        if (selectedChapterId && volume.chapters.some((c) => c.id === selectedChapterId)) {
          setSelectedChapterId(null)
        }
        message.success('卷已删除')
      }
    })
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
  const handleTreeDrop: NonNullable<TreeProps['onDrop']> = (info) => {
    const dragKey = String(info.dragNode.key)
    const dropKey = String(info.node.key)
    if (dragKey === dropKey) return

    // antd 给出的 dropPosition 是树中的绝对位置，这里换算成相对目标节点的 -1/0/1
    const dropPos = info.node.pos.split('-')
    const relativePosition = info.dropPosition - Number(dropPos[dropPos.length - 1])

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
        // 放在卷间隙上方时插到目标前，其余情况插到目标后
        const insertIndex = info.dropToGap && relativePosition < 0 ? targetIndex : targetIndex + 1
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
      if (!targetChapterVolume) {
        target.chapters.push(moved)
        return
      }

      const targetIndex = target.chapters.findIndex((c) => c.id === dropKey)
      if (targetIndex < 0) {
        target.chapters.push(moved)
        return
      }

      let insertIndex = targetIndex
      // 放在目标章节下方（间隙下侧或直接拖到章节上）
      if (!info.dropToGap || relativePosition > 0) insertIndex += 1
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

  // 打开“新建章节”弹窗：优先当前章节所属卷，否则第一卷
  const handleQuickAddChapter = (): void => {
    if (props.chapterData.volumes.length === 0) {
      openDialog({ type: 'newVolume' })
      return
    }
    const volumeId =
      (currentChapter && volumeOfChapter.get(currentChapter.id)?.id) ?? props.chapterData.volumes[0].id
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
  const handleExport = useCallback(async (format: ExportFormat): Promise<void> => {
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
  }, [props.chapterData, props.novelPath])

  // 暴露给上层（顶部菜单、快捷键、底部工具）的能力：查询脏状态、保存、导出整本小说、插入文本
  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => editorRef.current?.isDirty() ?? false,
      save: () => editorRef.current?.save() ?? Promise.resolve(true),
      exportNovel: handleExport,
      insertText: (text: string): boolean => editorRef.current?.insertText(text) ?? false,
      getContent: (): string => editorRef.current?.getContent() ?? ''
    }),
    [handleExport]
  )

  // 卷菜单：右键与标题右侧“…”共用
  const buildVolumeMenu = (volume: VolumeInfo): MenuProps => {
    const index = props.chapterData.volumes.findIndex((v) => v.id === volume.id)
    const isFirst = index <= 0
    const isLast = index === props.chapterData.volumes.length - 1

    return {
      items: [
        { key: 'newChapter', label: '新建章节' },
        { key: 'outline', label: '编辑大纲' },
        { key: 'rename', label: '重命名卷' },
        { type: 'divider' },
        { key: 'moveUp', label: '上移卷', disabled: isFirst },
        { key: 'moveDown', label: '下移卷', disabled: isLast },
        { type: 'divider' },
        { key: 'delete', label: '删除卷', danger: true }
      ],
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation()
        if (key === 'newChapter') {
          openDialog(
            { type: 'newChapter', volumeId: volume.id },
            buildNewChapterTitle(volume.id)
          )
        } else if (key === 'outline') {
          // 直接定位到该卷的大纲
          setOutlineVolumeId(volume.id)
          setOutlineOpen(true)
        } else if (key === 'rename') {
          openDialog({ type: 'renameVolume', volumeId: volume.id }, volume.title)
        } else if (key === 'moveUp') {
          handleMoveVolume(volume.id, -1)
        } else if (key === 'moveDown') {
          handleMoveVolume(volume.id, 1)
        } else if (key === 'delete') {
          handleDeleteVolume(volume)
        }
      }
    }
  }

  // 章节菜单：右键与标题右侧“…”共用
  const buildChapterMenu = (chapter: ChapterInfo): MenuProps => {
    const volume = volumeOfChapter.get(chapter.id)
    const index = volume ? volume.chapters.findIndex((c) => c.id === chapter.id) : -1
    const isFirst = index <= 0
    const isLast = volume ? index === volume.chapters.length - 1 : true
    const otherVolumes = props.chapterData.volumes.filter((v) => v.id !== volume?.id)

    return {
      items: [
        { key: 'rename', label: '重命名章节' },
        { key: 'moveUp', label: '上移', disabled: isFirst },
        { key: 'moveDown', label: '下移', disabled: isLast },
        otherVolumes.length > 0
          ? {
              key: 'moveToVolume',
              label: '移动到卷',
              children: otherVolumes.map((item) => ({
                key: `moveToVolume:${item.id}`,
                label: item.title
              }))
            }
          : { key: 'moveToVolume', label: '移动到卷（无其他卷）', disabled: true },
        { type: 'divider' },
        { key: 'delete', label: '删除章节', danger: true }
      ],
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation()
        if (key === 'rename') {
          openDialog({ type: 'renameChapter', chapterId: chapter.id }, chapter.title)
        } else if (key === 'moveUp') {
          handleMoveChapter(chapter.id, -1)
        } else if (key === 'moveDown') {
          handleMoveChapter(chapter.id, 1)
        } else if (key.startsWith('moveToVolume:')) {
          handleMoveChapterToVolume(chapter.id, key.slice('moveToVolume:'.length))
        } else if (key === 'delete') {
          handleDeleteChapter(chapter)
        }
      }
    }
  }

  // 构建树形数据（搜索时仅保留匹配章节，并隐藏无匹配章节的卷）
  const buildTreeData = (): TreeDataNode[] => {
    const visibleIds = new Set(filteredChapters.map((c) => c.id))
    const isSearching = searchText.trim().length > 0

    return props.chapterData.volumes
      .filter((volume) => !isSearching || volume.chapters.some((c) => visibleIds.has(c.id)))
      .map((volume) => ({
        key: volume.id,
        title: (
          <div className='my-0.5 flex w-full min-w-0 cursor-pointer items-center gap-1 px-2 py-1'>
            {/* 文件夹图标与卷名放在同一行；开合由 CSS 跟随展开状态切换 */}
            <span className='volume-folder-icon shrink-0'>
              <FolderOutlined className='volume-folder-closed text-yellow-500' />
              <FolderOpenOutlined className='volume-folder-open text-yellow-500' />
            </span>
            <Dropdown trigger={['contextMenu']} menu={buildVolumeMenu(volume)}>
              <span className='min-w-0 flex-1 truncate select-none'>
                <span className='font-medium text-base-content'>{volume.title}</span>
                <span className='ml-1 text-xs text-base-content/50'>({volume.chapters.length})</span>
                {/* 已填写本卷大纲时显示轻量标记 */}
                {volume.outline?.trim() ? (
                  <ProfileOutlined
                    className='ml-1 text-[11px] text-cyan-500'
                    title='已填写本卷大纲'
                  />
                ) : null}
              </span>
            </Dropdown>
            {/* 可见的“…”菜单，避免只能靠右键发现操作 */}
            <Dropdown trigger={['click']} menu={buildVolumeMenu(volume)}>
              <Button
                size='small'
                type='text'
                icon={<MoreOutlined />}
                className='shrink-0 text-base-content/50 hover:text-base-content/70'
                onClick={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
              />
            </Dropdown>
          </div>
        ),
        children: ((): TreeDataNode[] => {
          const visibleChapters = volume.chapters.filter((chapter) =>
            visibleIds.has(chapter.id)
          )
          if (visibleChapters.length > 0) {
            return visibleChapters.map((chapter) => ({
              key: chapter.id,
              isLeaf: true,
              title: (
                <div className='ml-1 flex w-full min-w-0 items-center gap-1 border-l border-base-300 py-0.5 pl-2'>
                  <FileTextOutlined className='shrink-0 text-cyan-500' />
                  <Dropdown trigger={['contextMenu']} menu={buildChapterMenu(chapter)}>
                    <span className='min-w-0 flex-1 truncate select-none'>{chapter.title}</span>
                  </Dropdown>
                  <Dropdown trigger={['click']} menu={buildChapterMenu(chapter)}>
                    <Button
                      size='small'
                      type='text'
                      icon={<MoreOutlined />}
                      className='shrink-0 text-base-content/50 hover:text-base-content/70'
                      onClick={(event) => event.stopPropagation()}
                      onMouseDown={(event) => event.stopPropagation()}
                    />
                  </Dropdown>
                </div>
              )
            }))
          }

          // 搜索时隐藏空卷占位；平时展开空卷时提供直接的添加入口
          if (isSearching) return []
          return [
            {
              key: `add-chapter-${volume.id}`,
              isLeaf: true,
              selectable: false,
              title: (
                <div className='ml-1 border-l border-dashed border-base-300 py-0.5 pl-2'>
                  <span
                    className='cursor-pointer text-xs text-base-content/50 hover:text-cyan-600'
                    onClick={(event) => {
                      event.stopPropagation()
                      openDialog(
                        { type: 'newChapter', volumeId: volume.id },
                        buildNewChapterTitle(volume.id)
                      )
                    }}
                  >
                    + 添加章节
                  </span>
                </div>
              )
            }
          ]
        })()
      }))
  }

  const treeData = buildTreeData()

  const sidebarContent = (
    <div className='flex h-full flex-col border-r border-base-300 bg-base-100'>
      <div className='p-2 border-b border-base-300 flex flex-wrap items-center gap-2'>
        <Button
          size='small'
          icon={<SettingOutlined />}
          onClick={() => props.onOpenSettings?.()}
        >
          设置
        </Button>
        <Button size='small' icon={<PlusOutlined />} onClick={handleQuickAddChapter}>
          新建章节
        </Button>
        <Button size='small' type='text' onClick={() => openDialog({ type: 'newVolume' }, '新卷')}>
          新建卷
        </Button>
        <Button
          size='small'
          icon={<ApartmentOutlined />}
          onClick={() => {
            setChapterDrawerOpen(false)
            props.onOpenRelations?.(selectedChapterId)
          }}
        >
          关系图
        </Button>
        <Button
          size='small'
          icon={<ProfileOutlined />}
          onClick={() => {
            setOutlineVolumeId(null)
            setOutlineOpen(true)
          }}
        >
          大纲
        </Button>
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              { key: 'md', label: '导出为 Markdown' },
              { key: 'txt', label: '导出为 TXT' },
              { key: 'docx', label: '导出为 DOCX' }
            ],
            onClick: ({ key }) => {
              void handleExport(key as ExportFormat)
            }
          }}
        >
          <Button size='small' icon={<ExportOutlined />} loading={exporting}>
            导出
          </Button>
        </Dropdown>
      </div>

      <div className='p-2 border-b border-base-300'>
        <Input
          placeholder='搜索章节...'
          prefix={<SearchOutlined className='text-base-content/50' />}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          allowClear
        />
      </div>

      <div className='flex-1 overflow-auto p-2'>
        {props.chapterData.volumes.length === 0 ? (
          <Empty
            description='暂无章节，点击上方“新建卷”开始'
            className='mt-8'
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <Tree
            blockNode
            treeData={treeData}
            selectedKeys={selectedChapterId ? [selectedChapterId] : []}
            expandedKeys={expandedVolumeKeys}
            onSelect={handleTreeSelect}
            draggable={searchText.trim() ? false : { icon: false }}
            onDrop={handleTreeDrop}
            onExpand={(keys) => setExpandedVolumeKeys(keys.map(String))}
            className='w-full'
          />
        )}
      </div>

      <div className='p-2 border-t border-base-300 text-xs text-base-content/60 text-center'>
        {getFlatChapterList(props.chapterData).length} 个章节 / {props.chapterData.volumes.length} 卷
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
    <div className='h-full overflow-hidden'>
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
        <div className='h-full flex items-center justify-center text-base-content/50'>
          <Empty description='从左侧选择章节开始编辑' />
        </div>
      )}
    </div>
  )

  return (
    <div
      ref={splitterRef}
      className='h-full min-w-0 bg-base-200'
      style={{ height: '100%', overflow: 'hidden' }}
    >
      <Splitter
        className='h-full'
        onResizeEnd={(sizes) =>
          savePanelWidth(LocalStorageKeys.NOVEL_SIDEBAR_WIDTH, sizes[0])
        }
      >
        <Splitter.Panel
          style={narrowLayout ? { display: 'none' } : undefined}
          defaultSize={loadPanelWidth(
            LocalStorageKeys.NOVEL_SIDEBAR_WIDTH,
            SIDEBAR_DEFAULT_WIDTH,
            SIDEBAR_MIN_WIDTH,
            SIDEBAR_MAX_WIDTH
          )}
          min={SIDEBAR_MIN_WIDTH}
          max={maxSidebarWidth}
        >
          {sidebarContent}
        </Splitter.Panel>
        <Splitter.Panel>
          <div className='h-full flex flex-col'>
            {narrowLayout && (
              <div className='h-11 shrink-0 border-b border-base-300 bg-base-100 px-3 flex items-center'>
                <Button
                  size='small'
                  icon={<MenuOutlined />}
                  onClick={() => setChapterDrawerOpen(true)}
                >
                  章节
                </Button>
              </div>
            )}
            <div className='flex-1 min-h-0'>{editorContent}</div>
          </div>
        </Splitter.Panel>
      </Splitter>

      <Drawer
        title='章节'
        placement='left'
        open={narrowLayout && chapterDrawerOpen}
        onClose={() => setChapterDrawerOpen(false)}
        width={360}
        styles={{ body: { padding: 0 } }}
      >
        {sidebarContent}
      </Drawer>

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

      {/* 新建/重命名弹窗 */}
      <Modal
        open={dialog !== null}
        title={dialogTitle}
        okText='确定'
        cancelText='取消'
        confirmLoading={dialogLoading}
        onOk={handleDialogOk}
        onCancel={() => setDialog(null)}
      >
        <div className='space-y-3'>
          {/* 新建章节时可选择所属卷，默认当前章节所在卷 */}
          {dialog?.type === 'newChapter' && (
            <div>
              <div className='mb-1 text-xs text-base-content/60'>所属卷</div>
              <Select
                className='w-full'
                value={dialog.volumeId}
                options={props.chapterData.volumes.map((volume) => ({
                  value: volume.id,
                  label: `${volume.title}（${volume.chapters.length} 章）`
                }))}
                onChange={(volumeId) => {
                  setDialog({ type: 'newChapter', volumeId })
                  if (dialogValue === dialogDefaultTitle) {
                    const nextTitle = buildNewChapterTitle(volumeId)
                    setDialogValue(nextTitle)
                    setDialogDefaultTitle(nextTitle)
                  }
                }}
              />
            </div>
          )}
          <Input
            autoFocus
            value={dialogValue}
            placeholder='请输入名称'
            onChange={(e) => setDialogValue(e.target.value)}
            onPressEnter={handleDialogOk}
          />
        </div>
      </Modal>
    </div>
  )
  }
)

NovelEditorWithSidebar.displayName = 'NovelEditorWithSidebar'
