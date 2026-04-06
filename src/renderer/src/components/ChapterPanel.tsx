import { useEffect, useState } from 'react'
import {
  BookOutlined,
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  LeftOutlined,
  RightOutlined,
  LoadingOutlined,
  SettingOutlined,
  ReloadOutlined,
  FolderOutlined,
  FileOutlined,
  CaretDownOutlined,
  CaretRightOutlined
} from '@ant-design/icons'
import { Input, Button, Tooltip, message, Dropdown, Collapse, Modal } from 'antd'
import type { MenuProps } from 'antd'
import { ChapterInfo, ChapterFile, VolumeInfo, generateChapterId, generateVolumeId } from '../types/novel'
import { NovelSettings } from './NovelSettings'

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
  const [editingChapterInfo, setEditingChapterInfo] = useState<{ index: number; volumeIndex?: number } | null>(null)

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
      const success = await window.api.updateChapterFile(props.chapterFilePath, JSON.stringify(data, null, 2))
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
            updatedData.volumes = [{
              id: generateVolumeId(),
              title: '第一卷',
              chapters: [newChapter]
            }]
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

    Modal.confirm({
      title: '确认删除',
      content: `确定要删除卷 "${volume.title}" 吗？该卷下的 ${volume.chapters.length} 个章节也会被删除。`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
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
    })
  }

  // 删除章节
  const handleDeleteChapter = async (chapterIndex: number, volumeIndex?: number): Promise<void> => {
    const chapter = volumeIndex !== undefined
      ? chapterData?.volumes?.[volumeIndex]?.chapters[chapterIndex]
      : chapterData?.chapters?.[chapterIndex]
    if (!chapter) return

    Modal.confirm({
      title: '确认删除',
      content: `确定要删除章节 "${chapter.title}" 吗？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        // 删除文件
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        await window.api.deletePath(`${props.novelPath}/${chapter.file}`)

        if (volumeIndex !== undefined && chapterData) {
          const updatedData = { ...chapterData }
          updatedData.volumes = [...updatedData.volumes!]
          updatedData.volumes[volumeIndex].chapters = updatedData.volumes[volumeIndex].chapters.filter((_, i) => i !== chapterIndex)
          const success = await saveChapterData(updatedData)
          if (success) {
            message.success('章节删除成功')
          }
        }
      }
    })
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
  const handleRenameChapter = async (chapterIndex: number, volumeIndex: number | undefined, newTitle: string): Promise<void> => {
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

  // 移动章节
  const handleMoveChapter = async (
    fromVolumeIndex: number,
    fromChapterIndex: number,
    toVolumeIndex: number,
    toChapterIndex: number
  ): Promise<void> => {
    if (!chapterData) return
    const updatedData = { ...chapterData }
    updatedData.volumes = [...updatedData.volumes!]

    const [moved] = updatedData.volumes[fromVolumeIndex].chapters.splice(fromChapterIndex, 1)
    updatedData.volumes[toVolumeIndex].chapters.splice(toChapterIndex, 0, moved)

    const success = await saveChapterData(updatedData)
    if (success) {
      message.success('章节移动成功')
    }
  }

  // 获取卷的右键菜单
  const getVolumeMenuItems = (volumeIndex: number): MenuProps['items'] => [
    {
      key: 'addChapter',
      icon: <PlusOutlined />,
      label: '添加章节',
      onClick: () => openAddModal('chapter', volumeIndex)
    },
    { type: 'divider' },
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
  const getChapterMenuItems = (chapterIndex: number, volumeIndex: number): MenuProps['items'] => [
    {
      key: 'rename',
      icon: <EditOutlined />,
      label: '重命名',
      onClick: () => setEditingChapterInfo({ index: chapterIndex, volumeIndex })
    },
    { type: 'divider' },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
      onClick: () => handleDeleteChapter(chapterIndex, volumeIndex)
    }
  ]

  // 计算全局章节索引
  const getGlobalChapterIndex = (volumeIndex: number, chapterIndex: number): number => {
    let globalIndex = 0
    for (let i = 0; i < volumeIndex; i++) {
      globalIndex += chapterData?.volumes?.[i]?.chapters.length || 0
    }
    return globalIndex + chapterIndex
  }

  // 渲染章节项
  const renderChapterItem = (chapter: ChapterInfo, chapterIndex: number, volumeIndex: number): JSX.Element => {
    const globalIndex = getGlobalChapterIndex(volumeIndex, chapterIndex)
    const isSelected = globalIndex === props.currentChapterIndex

    return (
      <Dropdown key={chapter.id} menu={{ items: getChapterMenuItems(chapterIndex, volumeIndex) }} trigger={['contextMenu']}>
        <div
          className={`px-4 py-2 cursor-pointer hover:bg-gray-50 transition-colors flex items-center gap-2 ${
            isSelected ? 'bg-cyan-50 text-cyan-600' : ''
          }`}
          onClick={() => props.onSelectChapter(globalIndex, chapter, volumeIndex)}
        >
          <FileOutlined className='text-gray-400' />
          <span className='flex-1'>{chapter.title}</span>
        </div>
      </Dropdown>
    )
  }

  // 渲染卷
  const renderVolume = (volume: VolumeInfo, volumeIndex: number): JSX.Element => {
    return (
      <Collapse
        key={volume.id}
        className='border-0'
        expandIcon={({ isActive }) => isActive ? <CaretDownOutlined /> : <CaretRightOutlined />}
        items={[{
          key: volume.id,
          label: (
            <Dropdown menu={{ items: getVolumeMenuItems(volumeIndex) }} trigger={['contextMenu']}>
              <div className='flex items-center gap-2' onContextMenu={(e) => e.stopPropagation()}>
                <FolderOutlined className='text-blue-500' />
                <span className='font-medium'>{volume.title}</span>
                <span className='text-xs text-gray-400'>({volume.chapters.length})</span>
              </div>
            </Dropdown>
          ),
          children: (
            <div className='pl-4'>
              {volume.chapters.length === 0 ? (
                <div className='text-gray-400 text-sm py-2 px-4'>暂无章节</div>
              ) : (
                volume.chapters.map((chapter, idx) => renderChapterItem(chapter, idx, volumeIndex))
              )}
            </div>
          )
        }]}
      />
    )
  }

  if (isLoading) {
    return (
      <div className='h-full flex items-center justify-center bg-gray-50'>
        <LoadingOutlined spin style={{ fontSize: 24 }} />
      </div>
    )
  }

  const volumes = chapterData?.volumes || []
  const hasVolumes = volumes.length > 0

  return (
    <div className='h-full flex flex-col bg-white border-l border-gray-200'>
      {/* 头部 */}
      <div className='flex items-center justify-between p-3 border-b border-gray-200 bg-gray-50'>
        <div className='flex items-center gap-2'>
          <BookOutlined className='text-cyan-500' />
          <span className='font-semibold'>{chapterData?.name || '小说'}</span>
        </div>
        <div className='flex items-center gap-1'>
          <Tooltip title='小说设置'>
            <Button type='text' size='small' icon={<SettingOutlined />} onClick={() => setIsSettingsOpen(true)} />
          </Tooltip>
          <Tooltip title='关闭'>
            <Button type='text' size='small' onClick={props.onClose}>×</Button>
          </Tooltip>
        </div>
      </div>

      {/* 小说信息 */}
      <div className='px-3 py-2 border-b border-gray-100 text-sm text-gray-600'>
        <p>作者：{chapterData?.author || '未设置'}</p>
        <p className='truncate'>简介：{chapterData?.description || '暂无简介'}</p>
        <p>卷数：{volumes.length} | 章节数：{volumes.reduce((acc, v) => acc + v.chapters.length, 0)}</p>
      </div>

      {/* 工具栏 */}
      <div className='flex items-center gap-2 px-3 py-2 border-b border-gray-100'>
        <Dropdown menu={{
          items: [
            {
              key: 'addVolume',
              icon: <FolderOutlined />,
              label: '新建卷',
              onClick: () => openAddModal('volume')
            },
            {
              key: 'addChapter',
              icon: <FileOutlined />,
              label: '新建章节',
              onClick: () => openAddModal('chapter')
            }
          ]
        }} trigger={['click']}>
          <Button type='primary' icon={<PlusOutlined />} size='small'>添加</Button>
        </Dropdown>
        <Tooltip title='刷新'>
          <Button type='text' size='small' icon={<ReloadOutlined />} onClick={loadChapterData} />
        </Tooltip>
      </div>

      {/* 章节列表 */}
      <div className='flex-1 overflow-auto'>
        {!hasVolumes ? (
          <div className='flex flex-col items-center justify-center h-full text-gray-400'>
            <FolderOutlined style={{ fontSize: 48 }} />
            <p className='mt-4'>暂无卷，点击上方"添加"按钮创建</p>
          </div>
        ) : (
          <div className='px-2 py-2'>
            <Collapse
              defaultActiveKey={volumes.map(v => v.id)}
              expandIconPosition='start'
              className='bg-transparent'
              items={volumes.map((volume, idx) => ({
                key: volume.id,
                label: (
                  <Dropdown menu={{ items: getVolumeMenuItems(idx) }} trigger={['contextMenu']}>
                    <div
                      className='flex items-center gap-2'
                      onContextMenu={(e) => e.stopPropagation()}
                    >
                      <FolderOutlined className='text-blue-500' />
                      {editingVolumeIndex === idx ? (
                        <Input
                          size='small'
                          defaultValue={volume.title}
                          autoFocus
                          onPressEnter={(e) => handleRenameVolume(idx, (e.target as HTMLInputElement).value)}
                          onBlur={(e) => handleRenameVolume(idx, e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      ) : (
                        <>
                          <span className='font-medium'>{volume.title}</span>
                          <span className='text-xs text-gray-400'>({volume.chapters.length})</span>
                        </>
                      )}
                    </div>
                  </Dropdown>
                ),
                children: (
                  <div className='pl-4'>
                    {volume.chapters.length === 0 ? (
                      <div
                        className='text-gray-400 text-sm py-2 px-4 cursor-pointer hover:text-blue-500'
                        onClick={() => openAddModal('chapter', idx)}
                      >
                        + 添加章节
                      </div>
                    ) : (
                      volume.chapters.map((chapter, cIdx) => {
                        const globalIdx = getGlobalChapterIndex(idx, cIdx)
                        const isSelected = globalIdx === props.currentChapterIndex

                        return (
                          <Dropdown key={chapter.id} menu={{ items: getChapterMenuItems(cIdx, idx) }} trigger={['contextMenu']}>
                            <div
                              className={`px-4 py-2 cursor-pointer hover:bg-gray-50 flex items-center gap-2 rounded ${
                                isSelected ? 'bg-cyan-50 text-cyan-600' : ''
                              }`}
                              onClick={() => props.onSelectChapter(globalIdx, chapter, idx)}
                            >
                              <FileOutlined className='text-gray-400' />
                              <span className='flex-1'>{chapter.title}</span>
                              <span className='text-xs text-gray-400'>{chapter.file}</span>
                            </div>
                          </Dropdown>
                        )
                      })
                    )}
                  </div>
                )
              }))}
            />
          </div>
        )}
      </div>

      {/* 添加弹窗 */}
      <Modal
        title={addModalType === 'volume' ? '新建卷' : '新建章节'}
        open={isAddModalOpen}
        onOk={handleAdd}
        onCancel={() => setIsAddModalOpen(false)}
        confirmLoading={isAdding}
        okText='添加'
        cancelText='取消'
      >
        <div className='py-4'>
          <Input
            placeholder={addModalType === 'volume' ? '请输入卷名' : '请输入章节标题'}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onPressEnter={handleAdd}
            autoFocus
          />
          {addModalType === 'chapter' && targetVolumeIndex !== undefined && targetVolumeIndex >= 0 && volumes[targetVolumeIndex] && (
            <p className='mt-2 text-sm text-gray-500'>
              将添加到「{volumes[targetVolumeIndex].title}」
            </p>
          )}
        </div>
      </Modal>

      {/* 重命名章节弹窗 */}
      <Modal
        title='重命名章节'
        open={editingChapterInfo !== null}
        onOk={() => {
          const input = document.getElementById('rename-chapter-input') as HTMLInputElement
          if (editingChapterInfo && input?.value) {
            handleRenameChapter(editingChapterInfo.index, editingChapterInfo.volumeIndex, input.value)
          }
        }}
        onCancel={() => setEditingChapterInfo(null)}
        okText='确定'
        cancelText='取消'
      >
        <div className='py-4'>
          <Input
            id='rename-chapter-input'
            placeholder='请输入新标题'
            autoFocus
            onPressEnter={(e) => {
              const value = (e.target as HTMLInputElement).value
              if (editingChapterInfo) {
                handleRenameChapter(editingChapterInfo.index, editingChapterInfo.volumeIndex, value)
              }
            }}
          />
        </div>
      </Modal>

      {/* 小说设置弹窗 */}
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
