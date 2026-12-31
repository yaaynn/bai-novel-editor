import { JSX, useEffect, useState, type MouseEvent } from 'react'
import {
  BookOutlined,
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  LoadingOutlined,
  SettingOutlined,
  ReloadOutlined,
  FolderOutlined,
  FileOutlined
} from './icons'
import { message } from './notifications'
import {
  ChapterInfo,
  ChapterFile,
  VolumeInfo,
  generateChapterId,
  generateVolumeId
} from '../types/novel'
import { NovelSettings } from './NovelSettings'
import { ModalDialog } from './ModalDialog'

interface ChapterContextMenuItem {
  key: string
  icon: JSX.Element
  label: string
  onClick: () => void
  danger?: boolean
}

interface ChapterContextMenu {
  x: number
  y: number
  items: ChapterContextMenuItem[]
}

interface ChapterPanelProps {
  novelPath: string
  chapterFilePath: string
  onSelectChapter: (index: number, chapterInfo: ChapterInfo, volumeIndex?: number) => void
  onClose: () => void
  currentChapterIndex: number
}

export const ChapterPanel = (props: ChapterPanelProps): JSX.Element => {
  const [chapterData, setChapterData] = useState<ChapterFile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [addModalType, setAddModalType] = useState<'chapter' | 'volume'>('chapter')
  const [newTitle, setNewTitle] = useState('')
  const [targetVolumeIndex, setTargetVolumeIndex] = useState<number | undefined>(undefined)
  const [isAdding, setIsAdding] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [editingVolumeIndex, setEditingVolumeIndex] = useState<number | null>(null)
  const [editingChapterInfo, setEditingChapterInfo] = useState<{
    index: number
    volumeIndex?: number
  } | null>(null)
  const [contextMenu, setContextMenu] = useState<ChapterContextMenu | null>(null)
  const [expandedVolumes, setExpandedVolumes] = useState<Record<string, boolean>>({})
  const [renameChapterTitle, setRenameChapterTitle] = useState('')

  // 加载章节数据
  useEffect(() => {
    loadChapterData()
  }, [props.chapterFilePath])

  const loadChapterData = async (): Promise<void> => {
    setIsLoading(true)
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const content = await window.api.readFile(props.chapterFilePath)
      const data = JSON.parse(content) as ChapterFile
      // 确保有 volumes 字段
      if (!data.volumes) {
        data.volumes = []
      }
      setChapterData(data)
    } catch (error) {
      message.error('加载章节信息失败')
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  // 保存章节数据
  const saveChapterData = async (data: ChapterFile): Promise<boolean> => {
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const success = await window.api.updateChapterFile(
        props.chapterFilePath,
        JSON.stringify(data, null, 2)
      )
      if (success) {
        setChapterData(data)
      }
      return success
    } catch (error) {
      console.error('保存章节信息失败:', error)
      return false
    }
  }

  // 打开添加弹窗
  const openAddModal = (type: 'chapter' | 'volume', volumeIndex?: number): void => {
    setAddModalType(type)
    setNewTitle('')
    setTargetVolumeIndex(volumeIndex)
    setIsAddModalOpen(true)
  }

  // 添加卷或章节
  const handleAdd = async (): Promise<void> => {
    if (!newTitle.trim() || !chapterData) return

    setIsAdding(true)
    try {
      if (addModalType === 'volume') {
        // 添加新卷
        const newVolume: VolumeInfo = {
          id: generateVolumeId(),
          title: newTitle.trim(),
          chapters: []
        }
        const updatedData = {
          ...chapterData,
          volumes: [...(chapterData.volumes || []), newVolume]
        }
        const success = await saveChapterData(updatedData)
        if (success) {
          message.success('卷添加成功')
          setIsAddModalOpen(false)
        }
      } else {
        // 添加章节
        const fileName = `chapter-${String((chapterData.volumes?.reduce((acc, v) => acc + v.chapters.length, 0) || 0) + 1).padStart(3, '0')}.md`
        const newChapter: ChapterInfo = {
          id: generateChapterId(),
          title: newTitle.trim(),
          file: fileName
        }

        // 创建章节文件
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        await window.api.createFile(props.novelPath, fileName, `# ${newTitle.trim()}\n\n`)

        const updatedData = { ...chapterData }
        if (targetVolumeIndex !== undefined && targetVolumeIndex >= 0) {
          // 添加到指定卷
          updatedData.volumes = [...(updatedData.volumes || [])]
          updatedData.volumes[targetVolumeIndex].chapters.push(newChapter)
        } else {
          // 添加到第一卷，如果没有卷则创建第一卷
          if (updatedData.volumes && updatedData.volumes.length > 0) {
            updatedData.volumes[0].chapters.push(newChapter)
          } else {
            updatedData.volumes = [
              {
                id: generateVolumeId(),
                title: '第一卷',
                chapters: [newChapter]
              }
            ]
          }
        }

        const success = await saveChapterData(updatedData)
        if (success) {
          message.success('章节添加成功')
          setIsAddModalOpen(false)
        }
      }
    } finally {
      setIsAdding(false)
    }
  }

  // 删除卷
  const handleDeleteVolume = async (volumeIndex: number): Promise<void> => {
    const volume = chapterData?.volumes?.[volumeIndex]
    if (!volume) return

    if (
      !window.confirm(
        `确定要删除卷 "${volume.title}" 吗？该卷下的 ${volume.chapters.length} 个章节也会被删除。`
      )
    )
      return
    if (!chapterData) return
    // 删除章节文件
    for (const chapter of volume.chapters) {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      await window.api.deletePath(`${props.novelPath}/${chapter.file}`)
    }
    // 更新数据
    const updatedData = { ...chapterData }
    updatedData.volumes = updatedData.volumes?.filter((_, i) => i !== volumeIndex)
    const success = await saveChapterData(updatedData)
    if (success) {
      message.success('卷删除成功')
    }
  }

  // 删除章节
  const handleDeleteChapter = async (chapterIndex: number, volumeIndex?: number): Promise<void> => {
    const chapter =
      volumeIndex !== undefined
        ? chapterData?.volumes?.[volumeIndex]?.chapters[chapterIndex]
        : chapterData?.chapters?.[chapterIndex]
    if (!chapter) return

    if (!window.confirm(`确定要删除章节 "${chapter.title}" 吗？`)) return
    // 删除文件
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    await window.api.deletePath(`${props.novelPath}/${chapter.file}`)

    if (volumeIndex !== undefined && chapterData) {
      const updatedData = { ...chapterData }
      updatedData.volumes = [...updatedData.volumes!]
      updatedData.volumes[volumeIndex].chapters = updatedData.volumes[volumeIndex].chapters.filter(
        (_, i) => i !== chapterIndex
      )
      const success = await saveChapterData(updatedData)
      if (success) {
        message.success('章节删除成功')
      }
    }
  }

  // 重命名卷
  const handleRenameVolume = async (volumeIndex: number, newTitle: string): Promise<void> => {
    if (!chapterData || !newTitle.trim()) return
    const updatedData = { ...chapterData }
    updatedData.volumes = [...updatedData.volumes!]
    updatedData.volumes[volumeIndex].title = newTitle.trim()
    const success = await saveChapterData(updatedData)
    if (success) {
      setEditingVolumeIndex(null)
      message.success('卷名修改成功')
    }
  }

  // 重命名章节
  const handleRenameChapter = async (
    chapterIndex: number,
    volumeIndex: number | undefined,
    newTitle: string
  ): Promise<void> => {
    if (!chapterData || !newTitle.trim()) return
    const updatedData = { ...chapterData }
    if (volumeIndex !== undefined) {
      updatedData.volumes = [...updatedData.volumes!]
      updatedData.volumes[volumeIndex].chapters = [...updatedData.volumes[volumeIndex].chapters]
      updatedData.volumes[volumeIndex].chapters[chapterIndex].title = newTitle.trim()
    }
    const success = await saveChapterData(updatedData)
    if (success) {
      setEditingChapterInfo(null)
      message.success('章节名修改成功')
    }
  }

  // 获取卷的右键菜单
  const getVolumeMenuItems = (volumeIndex: number): ChapterContextMenuItem[] => [
    {
      key: 'addChapter',
      icon: <PlusOutlined />,
      label: '添加章节',
      onClick: () => openAddModal('chapter', volumeIndex)
    },
    {
      key: 'rename',
      icon: <EditOutlined />,
      label: '重命名',
      onClick: () => setEditingVolumeIndex(volumeIndex)
    },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
      onClick: () => handleDeleteVolume(volumeIndex)
    }
  ]

  // 获取章节的右键菜单
  const getChapterMenuItems = (
    chapterIndex: number,
    volumeIndex: number
  ): ChapterContextMenuItem[] => [
    {
      key: 'rename',
      icon: <EditOutlined />,
      label: '重命名',
      onClick: () => {
        setRenameChapterTitle(
          chapterData?.volumes?.[volumeIndex]?.chapters[chapterIndex]?.title || ''
        )
        setEditingChapterInfo({ index: chapterIndex, volumeIndex })
      }
    },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
      onClick: () => handleDeleteChapter(chapterIndex, volumeIndex)
    }
  ]

  const openContextMenu = (event: MouseEvent, items: ChapterContextMenuItem[]): void => {
    event.preventDefault()
    event.stopPropagation()
    setContextMenu({ x: event.clientX, y: event.clientY, items })
  }

  // 计算全局章节索引
  const getGlobalChapterIndex = (volumeIndex: number, chapterIndex: number): number => {
    let globalIndex = 0
    for (let i = 0; i < volumeIndex; i++) {
      globalIndex += chapterData?.volumes?.[i]?.chapters.length || 0
    }
    return globalIndex + chapterIndex
  }

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-base-100">
        <LoadingOutlined className="animate-spin text-2xl" />
      </div>
    )
  }

  const volumes = chapterData?.volumes || []
  const hasVolumes = volumes.length > 0

  return (
    <div
      className="h-full flex flex-col bg-base-100 border-l border-base-300"
      onClick={() => contextMenu && setContextMenu(null)}
    >
      {/* 头部 */}
      <div className="flex items-center justify-between p-3 border-b border-base-300 bg-base-200">
        <div className="flex items-center gap-2">
          <BookOutlined className="text-cyan-500" />
          <span className="font-semibold">{chapterData?.name || '小说'}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            title="小说设置"
            aria-label="小说设置"
            onClick={() => setIsSettingsOpen(true)}
          >
            <SettingOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            title="关闭"
            aria-label="关闭"
            onClick={props.onClose}
          >
            ×
          </button>
        </div>
      </div>

      {/* 小说信息 */}
      <div className="px-3 py-2 border-b border-base-300 text-sm text-base-content/70">
        <p>作者：{chapterData?.author || '未设置'}</p>
        <p className="truncate">简介：{chapterData?.description || '暂无简介'}</p>
        <p>
          卷数：{volumes.length} | 章节数：{volumes.reduce((acc, v) => acc + v.chapters.length, 0)}
        </p>
      </div>

      {/* 工具栏 */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-base-300">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => openAddModal('volume')}
        >
          <FolderOutlined />
          新建卷
        </button>
        <button type="button" className="btn btn-sm" onClick={() => openAddModal('chapter')}>
          <FileOutlined />
          新建章节
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-square"
          title="刷新"
          aria-label="刷新"
          onClick={loadChapterData}
        >
          <ReloadOutlined />
        </button>
      </div>

      {/* 章节列表 */}
      <div className="flex-1 overflow-auto">
        {!hasVolumes ? (
          <div className="flex flex-col items-center justify-center h-full text-base-content/50">
            <FolderOutlined className="text-5xl" />
            <p className="mt-4">暂无卷，点击上方“添加”按钮创建</p>
          </div>
        ) : (
          <div className="px-2 py-2 space-y-1">
            {volumes.map((volume, idx) => (
              <details
                key={volume.id}
                open={expandedVolumes[volume.id] ?? true}
                onToggle={(event) =>
                  setExpandedVolumes((expanded) => ({
                    ...expanded,
                    [volume.id]: event.currentTarget.open
                  }))
                }
                onContextMenu={(event) => openContextMenu(event, getVolumeMenuItems(idx))}
                className="group rounded-lg"
              >
                <summary className="flex cursor-pointer list-none items-center gap-2 rounded px-2 py-2 hover:bg-base-200">
                  <span className="transition-transform group-open:rotate-90">▶</span>
                  <FolderOutlined className="text-blue-500" />
                  {editingVolumeIndex === idx ? (
                    <input
                      className="input input-bordered input-xs flex-1"
                      defaultValue={volume.title}
                      autoFocus
                      onKeyDown={(event) => {
                        if (event.key === 'Enter')
                          void handleRenameVolume(idx, (event.target as HTMLInputElement).value)
                      }}
                      onBlur={(event) => void handleRenameVolume(idx, event.target.value)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyUp={(event) => event.stopPropagation()}
                    />
                  ) : (
                    <>
                      <span className="font-medium flex-1">{volume.title}</span>
                      <span className="text-xs text-base-content/50">
                        ({volume.chapters.length})
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    aria-label={`卷 ${volume.title} 的操作`}
                    onClick={(event) => openContextMenu(event, getVolumeMenuItems(idx))}
                  >
                    •••
                  </button>
                </summary>
                <div className="pl-5">
                  {volume.chapters.length === 0 ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm w-full justify-start text-base-content/50"
                      onClick={() => openAddModal('chapter', idx)}
                    >
                      + 添加章节
                    </button>
                  ) : (
                    volume.chapters.map((chapter, cIdx) => {
                      const globalIdx = getGlobalChapterIndex(idx, cIdx)
                      const isSelected = globalIdx === props.currentChapterIndex

                      return (
                        <div
                          key={chapter.id}
                          className={`px-3 py-2 cursor-pointer hover:bg-base-200 flex items-center gap-2 rounded ${
                            isSelected ? 'bg-primary/10 text-primary' : ''
                          }`}
                          onClick={() => props.onSelectChapter(globalIdx, chapter, idx)}
                          onContextMenu={(event) =>
                            openContextMenu(event, getChapterMenuItems(cIdx, idx))
                          }
                        >
                          <FileOutlined className="text-base-content/50" />
                          <span className="flex-1 truncate">{chapter.title}</span>
                          <span className="text-xs text-base-content/50">{chapter.file}</span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            aria-label={`章节 ${chapter.title} 的操作`}
                            onClick={(event) => {
                              event.stopPropagation()
                              openContextMenu(event, getChapterMenuItems(cIdx, idx))
                            }}
                          >
                            •••
                          </button>
                        </div>
                      )
                    })
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>

      {/* 添加弹窗 */}
      <ModalDialog
        open={isAddModalOpen}
        title={addModalType === 'volume' ? '新建卷' : '新建章节'}
        onClose={() => setIsAddModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setIsAddModalOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isAdding || !newTitle.trim()}
              onClick={() => void handleAdd()}
            >
              {isAdding ? '添加中…' : '添加'}
            </button>
          </>
        }
      >
        <div className="py-4">
          <input
            className="input input-bordered w-full"
            placeholder={addModalType === 'volume' ? '请输入卷名' : '请输入章节标题'}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void handleAdd()
            }}
            autoFocus
          />
          {addModalType === 'chapter' &&
            targetVolumeIndex !== undefined &&
            targetVolumeIndex >= 0 &&
            volumes[targetVolumeIndex] && (
              <p className="mt-2 text-sm text-gray-500">
                将添加到「{volumes[targetVolumeIndex].title}」
              </p>
            )}
        </div>
      </ModalDialog>

      {/* 重命名章节弹窗 */}
      <ModalDialog
        open={editingChapterInfo !== null}
        title="重命名章节"
        onClose={() => setEditingChapterInfo(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditingChapterInfo(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!renameChapterTitle.trim()}
              onClick={() => {
                if (editingChapterInfo) {
                  void handleRenameChapter(
                    editingChapterInfo.index,
                    editingChapterInfo.volumeIndex,
                    renameChapterTitle
                  )
                }
              }}
            >
              确定
            </button>
          </>
        }
      >
        <div className="py-4">
          <input
            className="input input-bordered w-full"
            placeholder="请输入新标题"
            value={renameChapterTitle}
            onChange={(event) => setRenameChapterTitle(event.target.value)}
            autoFocus
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              if (editingChapterInfo)
                void handleRenameChapter(
                  editingChapterInfo.index,
                  editingChapterInfo.volumeIndex,
                  renameChapterTitle
                )
            }}
          />
        </div>
      </ModalDialog>

      {/* 小说设置弹窗 */}
      {contextMenu && (
        <div
          className="fixed z-[100] min-w-40 rounded-box border border-base-300 bg-base-100 p-1 shadow-xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenu.items.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`btn btn-ghost btn-sm w-full justify-start ${item.danger ? 'text-error' : ''}`}
              onClick={() => {
                item.onClick()
                setContextMenu(null)
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
      <NovelSettings
        open={isSettingsOpen}
        chapterFilePath={props.chapterFilePath}
        onClose={() => setIsSettingsOpen(false)}
        onSave={async (data) => {
          const success = await saveChapterData({
            ...data,
            volumes: chapterData?.volumes || []
          })
          if (success) {
            await loadChapterData()
          }
          return success
        }}
      />
    </div>
  )
}
