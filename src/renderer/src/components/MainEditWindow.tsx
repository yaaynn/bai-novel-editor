import React, { JSX, useEffect, useState, useCallback, useRef } from 'react'
import { Tabs, TabsProps, TreeDataNode, message, Empty } from 'antd'
import { Editor } from './Editor'
import { NovelEditor } from './NovelEditor'
import { ChapterPanel } from './ChapterPanel'
import { NovelSettings } from './NovelSettings'
import { useCore } from '../providers/CoreProvider'
import { TabTitleComponent } from './TabTitleComponent'
import { ChapterInfo, ChapterFile, getFlatChapterList, findChapterIndexById } from '../types/novel'
import { BookOutlined, CloseOutlined, ReadOutlined } from '@ant-design/icons'
import { Button, Tooltip, Tabs as AntTabs } from 'antd'

type TargetKey = React.MouseEvent | React.KeyboardEvent | string

// 小说编辑状态
interface NovelEditingState {
  novelPath: string
  chapterFilePath: string
  currentChapterIndex: number
  loadedChapterIds: string[]
}

// 加载的章节内容
interface LoadedChapterContent {
  id: string
  content: string
  file: string
}

export const MainEditWindow = (): JSX.Element => {
  const { core } = useCore()

  const [activeKey, setActiveKey] = useState<string>()
  const [panes, setPanes] = useState<TabsProps['items']>([])

  // 小说编辑状态
  const [novelState, setNovelState] = useState<NovelEditingState | null>(null)
  const [showChapterPanel, setShowChapterPanel] = useState(false)
  const [showNovelSettings, setShowNovelSettings] = useState(false)
  const [novelSettingsPath, setNovelSettingsPath] = useState('')
  const [chapterData, setChapterData] = useState<ChapterFile | null>(null)

  // 已加载的章节内容（滑动窗口）
  const [loadedContents, setLoadedContents] = useState<Map<string, LoadedChapterContent>>(new Map())

  // 章节数据引用（用于回调中获取最新数据）
  const chapterDataRef = useRef<ChapterFile | null>(null)
  useEffect(() => {
    chapterDataRef.current = chapterData
  }, [chapterData])

  // region 文件处理
  async function handleReadFile(filePath: string): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    return await window.api.readFile(filePath)
  }

  async function handleSaveFile(filePath: string, fileContent: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    await window.api.saveFile(filePath, fileContent)
  }

  function handleUpdate(filename: string, key: string, _: string, updated: boolean): void {
    setPanes((prevState) => {
      const newEditorList = prevState?.map((item) => {
        if (item.key === key) {
          return { ...item, label: <TabTitleComponent title={filename} update={updated} /> }
        }
        return item
      })
      return newEditorList ?? []
    })
  }

  // endregion

  // region 滑动窗口管理

  // 计算需要加载的章节范围（当前 ±2）
  const calculateWindowRange = (totalChapters: number, currentIndex: number): number[] => {
    const range: number[] = []
    for (let i = currentIndex - 2; i <= currentIndex + 2; i++) {
      if (i >= 0 && i < totalChapters) {
        range.push(i)
      }
    }
    return range
  }

  // 加载指定索引的章节内容
  const loadChapterContent = useCallback(async (novelPath: string, chapterInfo: ChapterInfo): Promise<LoadedChapterContent | null> => {
    try {
      const filePath = `${novelPath}/${chapterInfo.file}`
      const content = await handleReadFile(filePath)
      return {
        id: chapterInfo.id,
        content,
        file: chapterInfo.file
      }
    } catch (error) {
      console.error('加载章节内容失败:', error)
      return null
    }
  }, [])

  // 更新滑动窗口
  const updateSlidingWindow = useCallback(async (novelPath: string, chapterList: ChapterInfo[], currentIndex: number) => {
    const neededIndices = calculateWindowRange(chapterList.length, currentIndex)
    const neededIds = neededIndices.map(i => chapterList[i].id)

    // 找出需要加载和需要卸载的章节
    setLoadedContents(prev => {
      const newMap = new Map(prev)
      const currentIds = new Set(newMap.keys())

      // 卸载不在窗口内的章节
      for (const id of currentIds) {
        if (!neededIds.includes(id)) {
          newMap.delete(id)
        }
      }

      return newMap
    })

    // 加载新章节
    for (const idx of neededIndices) {
      const chapterInfo = chapterList[idx]
      if (!loadedContents.has(chapterInfo.id)) {
        const loaded = await loadChapterContent(novelPath, chapterInfo)
        if (loaded) {
          setLoadedContents(prev => {
            const newMap = new Map(prev)
            newMap.set(loaded.id, loaded)
            return newMap
          })
        }
      }
    }
  }, [loadChapterContent, loadedContents])

  // endregion

  // region 小说处理

  // 保存当前章节到 .chapter 文件
  const saveCurrentChapterId = useCallback(async (chapterFilePath: string, chapterId: string) => {
    try {
      const content = await handleReadFile(chapterFilePath)
      const data = JSON.parse(content) as ChapterFile
      if (data.currentChapterId !== chapterId) {
        data.currentChapterId = chapterId
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        await window.api.updateChapterFile(chapterFilePath, JSON.stringify(data, null, 2))
      }
    } catch (error) {
      console.error('保存当前章节失败:', error)
    }
  }, [])

  // 打开小说
  const handleOpenNovel = useCallback(async (folderPath: string): Promise<void> => {
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const result = await window.api.checkChapterFolder(folderPath)
      if (!result.isChapterFolder || !result.chapterFilePath) {
        message.error('该文件夹不是小说文件夹')
        return
      }

      // 读取 .chapter 文件
      const content = await handleReadFile(result.chapterFilePath)
      const data: ChapterFile = JSON.parse(content)

      // 确保有 volumes 字段
      if (!data.volumes) {
        data.volumes = []
      }

      const allChapters = getFlatChapterList(data)

      if (allChapters.length === 0) {
        message.warning('小说暂无章节，请先添加章节')
        setNovelState({
          novelPath: folderPath,
          chapterFilePath: result.chapterFilePath,
          currentChapterIndex: -1,
          loadedChapterIds: []
        })
        setChapterData(data)
        setShowChapterPanel(true)
        return
      }

      // 确定要打开的章节（优先使用上次退出的章节）
      let targetIndex = 0
      if (data.currentChapterId) {
        const found = findChapterIndexById(data, data.currentChapterId)
        if (found) {
          targetIndex = found.index
        }
      }

      setChapterData(data)

      // 预加载滑动窗口内的章节
      const neededIndices = calculateWindowRange(allChapters.length, targetIndex)
      const newLoadedContents = new Map<string, LoadedChapterContent>()

      for (const idx of neededIndices) {
        const chapterInfo = allChapters[idx]
        const loaded = await loadChapterContent(folderPath, chapterInfo)
        if (loaded) {
          newLoadedContents.set(loaded.id, loaded)
        }
      }

      setLoadedContents(newLoadedContents)

      const targetChapter = allChapters[targetIndex]

      setNovelState({
        novelPath: folderPath,
        chapterFilePath: result.chapterFilePath,
        currentChapterIndex: targetIndex,
        loadedChapterIds: neededIndices.map(i => allChapters[i].id)
      })

      setActiveKey(`novel-${targetChapter.id}`)
      setShowChapterPanel(true)
    } catch (error) {
      message.error('打开小说失败')
      console.error(error)
    }
  }, [loadChapterContent])

  // 选择章节
  const handleSelectChapter = useCallback((index: number, chapterInfo: ChapterInfo, volumeIndex?: number): void => {
    if (!novelState || !chapterDataRef.current) return

    const allChapters = getFlatChapterList(chapterDataRef.current)

    setNovelState((prev) =>
      prev ? { ...prev, currentChapterIndex: index } : prev
    )
    setActiveKey(`novel-${chapterInfo.id}`)

    // 更新滑动窗口
    updateSlidingWindow(novelState.novelPath, allChapters, index)

    // 保存当前章节到 .chapter 文件
    saveCurrentChapterId(novelState.chapterFilePath, chapterInfo.id)
  }, [novelState, updateSlidingWindow, saveCurrentChapterId])

  // 保存章节内容
  const handleSaveChapter = useCallback(async (chapterId: string, content: string): Promise<boolean> => {
    if (!novelState || !chapterDataRef.current) return false

    try {
      const allChapters = getFlatChapterList(chapterDataRef.current)
      const chapterInfo = allChapters.find(c => c.id === chapterId)
      if (!chapterInfo) return false

      const filePath = `${novelState.novelPath}/${chapterInfo.file}`
      await handleSaveFile(filePath, content)

      // 更新本地缓存
      setLoadedContents(prev => {
        const newMap = new Map(prev)
        const existing = newMap.get(chapterId)
        if (existing) {
          newMap.set(chapterId, { ...existing, content })
        }
        return newMap
      })

      return true
    } catch {
      return false
    }
  }, [novelState])

  // 关闭小说
  const handleCloseNovel = useCallback((): void => {
    setNovelState(null)
    setShowChapterPanel(false)
    setActiveKey(undefined)
    setChapterData(null)
    setLoadedContents(new Map())
  }, [])

  // endregion

  // region 文件处理
  const handleOpenFile = async (fileNode: TreeDataNode): Promise<void> => {
    handleAddFilePane(fileNode)
  }

  const handleAddFilePane = (fileNode: TreeDataNode): void => {
    const filename = typeof fileNode.title === 'string' ? fileNode.title : ''
    const filepath =
      typeof fileNode.key === 'string' ? fileNode.key : fileNode.key ? fileNode.key.toString() : ''

    const pane = panes?.find((item) => item.key === filepath)
    if (pane) {
      doChangeActiveKey(filepath)
      return
    }

    if (fileNode.isLeaf && filename.endsWith('.md')) {
      setPanes((prevState) => {
        const newKey = filepath
        const $panes = prevState ?? []
        const newPanes = $panes.concat([
          {
            key: newKey,
            label: <TabTitleComponent title={filename} update={false} />,
            children: (
              <Editor
                currentKey={newKey}
                filename={filename}
                filepath={filepath}
                onReadFile={handleReadFile}
                onSaveFile={handleSaveFile}
                onUpdate={handleUpdate}
              />
            )
          }
        ])
        doChangeActiveKey(newKey)
        return newPanes
      })
    }
  }

  const handleEditorChange = ($activeKey: string): void => {
    doChangeActiveKey($activeKey)
  }

  function doChangeActiveKey($activeKey): void {
    setActiveKey(() => $activeKey)
    core.bus.emit('editor-activate-key:change', $activeKey)
  }

  const handleEditorEdit = (targetKey: TargetKey, action: 'add' | 'remove'): void => {
    if (action === 'remove') {
      // 如果关闭的是小说标签，询问是否关闭整个小说
      if (typeof targetKey === 'string' && targetKey.startsWith('novel-')) {
        // 保存当前章节
        if (novelState && chapterData) {
          const allChapters = getFlatChapterList(chapterData)
          const currentChapter = allChapters[novelState.currentChapterIndex]
          if (currentChapter) {
            saveCurrentChapterId(novelState.chapterFilePath, currentChapter.id)
          }
        }
        handleCloseNovel()
        return
      }

      const tabs = panes?.filter((item) => item.key !== targetKey) ?? []
      setPanes(tabs)
      if (tabs.length > 0) {
        handleEditorChange(tabs[0].key)
      }
    }
  }

  // 监听打开小说事件
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    core.bus.on('explorer:open-novel', handleOpenNovel)

    return (): void => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.off('explorer:open-novel', handleOpenNovel)
    }
  }, [handleOpenNovel])

  // 监听文件点击事件
  useEffect(() => {
    core.bus.on('explorer:file:click', handleOpenFile)

    return (): void => {
      core.bus.off('explorer:file:click', handleOpenFile)
    }
  }, [])

  // 获取章节信息
  const allChapters = chapterData ? getFlatChapterList(chapterData) : []
  const currentChapter = novelState && novelState.currentChapterIndex >= 0 ? allChapters[novelState.currentChapterIndex] : null
  const currentContent = currentChapter ? loadedContents.get(currentChapter.id) : null

  // 获取标签页中的章节（最多5个）
  const tabChapters = novelState ? novelState.loadedChapterIds.map(id => allChapters.find(c => c.id === id)).filter(Boolean) as ChapterInfo[] : []

  return (
    <div className='h-full w-full flex'>
      {/* 章节面板 */}
      {showChapterPanel && novelState && chapterData && (
        <div className='w-64 border-r border-gray-200'>
          <ChapterPanel
            novelPath={novelState.novelPath}
            chapterFilePath={novelState.chapterFilePath}
            currentChapterIndex={novelState.currentChapterIndex}
            onSelectChapter={handleSelectChapter}
            onClose={handleCloseNovel}
          />
        </div>
      )}

      {/* 主编辑区 */}
      <div className='flex-1 flex flex-col'>
        {/* 小说标签 */}
        {novelState && currentChapter && (
          <div className='flex items-center px-4 py-2 bg-cyan-50 border-b border-cyan-100'>
            <BookOutlined className='text-cyan-500 mr-2' />
            <span className='font-medium text-cyan-700'>
              {chapterData?.name} - {currentChapter.title}
            </span>
            <Tooltip title='关闭小说'>
              <Button
                type='text'
                size='small'
                icon={<CloseOutlined />}
                className='ml-auto'
                onClick={handleCloseNovel}
              />
            </Tooltip>
          </div>
        )}

        {/* 标签页和编辑器 */}
        <div className='flex-1 overflow-hidden'>
          {novelState && tabChapters.length > 0 ? (
            <Tabs
              className='h-full'
              activeKey={activeKey}
              type='editable-card'
              hideAdd={true}
              onChange={handleEditorChange}
              onEdit={(targetKey, action) => {
                // 小说章节标签不允许删除
                if (action === 'remove' && typeof targetKey === 'string' && targetKey.startsWith('novel-')) {
                  // 切换到该标签即可，不关闭
                  handleEditorChange(targetKey)
                }
              }}
              items={tabChapters.map(chapter => ({
                key: `novel-${chapter.id}`,
                label: (
                  <span className={chapter.id === currentChapter?.id ? 'text-cyan-600 font-medium' : ''}>
                    {chapter.title}
                  </span>
                ),
                children: (
                  <NovelEditor
                    novelPath={novelState.novelPath}
                    chapterInfo={chapter}
                    initialContent={loadedContents.get(chapter.id)?.content || ''}
                    onSave={(content) => handleSaveChapter(chapter.id, content)}
                    onContentChange={() => {}}
                  />
                )
              }))}
            />
          ) : (
            novelState ? (
              <div className='h-full flex items-center justify-center bg-gray-50'>
                <Empty
                  image={<ReadOutlined style={{ fontSize: 64, color: '#ccc' }} />}
                  description={
                    <span className='text-gray-500'>
                      暂无加载的章节<br />
                      <span className='text-sm'>从左侧面板选择一个章节打开</span>
                    </span>
                  }
                />
              </div>
            ) : (
              <Tabs
                className={'h-full ants-tabs-content-full'}
                activeKey={activeKey}
                items={panes}
                type={'editable-card'}
                hideAdd={true}
                onChange={handleEditorChange}
                onEdit={handleEditorEdit}
              />
            )
          )}
        </div>
      </div>

      {/* 小说设置弹窗 */}
      <NovelSettings
        open={showNovelSettings}
        chapterFilePath={novelSettingsPath}
        onClose={() => setShowNovelSettings(false)}
        onSave={async (data) => {
          try {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            return await window.api.updateChapterFile(
              novelSettingsPath,
              JSON.stringify(data, null, 2)
            )
          } catch (error) {
            console.error('保存小说设置失败:', error)
            return false
          }
        }}
      />
    </div>
  )
}
