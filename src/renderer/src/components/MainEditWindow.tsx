import React, { JSX, useEffect, useState, useCallback, useRef } from 'react'
import { Tabs, TabsProps, TreeDataNode, message, Empty, Modal } from 'antd'
import { Editor } from './Editor'
import { NovelEditor } from './NovelEditor'
import { NovelSettings } from './NovelSettings'
import { RoleEditor } from './RoleEditor'
import { RoleSettings } from './RoleSettings'
import { useCore } from '../providers/CoreProvider'
import { TabTitleComponent } from './TabTitleComponent'
import { ChapterInfo, ChapterFile, getFlatChapterList, findChapterIndexById } from '../types/novel'
import { Role, RoleFile, createDefaultRoleFile } from '../types/role'
import {
  BookOutlined,
  CloseOutlined,
  TeamOutlined,
  FileTextOutlined
} from '@ant-design/icons'
import { Button } from 'antd'

// Tab 类型
export type TabType = 'novel' | 'role' | 'chapter' | 'file'

// 统一的 Tab 项
export interface EditTab {
  key: string
  type: TabType
  title: string
  novelPath?: string
  rolePath?: string
  roleFilePath?: string
  chapterId?: string
  chapterFile?: string
  filePath?: string
  chapterData?: ChapterFile
  roleData?: RoleFile
  chapterInfo?: ChapterInfo
  role?: Role
}

export const MainEditWindow = (): JSX.Element => {
  const { core } = useCore()

  // 所有打开的 Tab
  const [tabs, setTabs] = useState<EditTab[]>([])
  const [activeTabKey, setActiveTabKey] = useState<string>()

  // 当前打开的小说数据
  const [chapterData, setChapterData] = useState<ChapterFile | null>(null)

  // 当前打开的角色数据
  const [roleData, setRoleData] = useState<RoleFile | null>(null)

  // 已加载的章节内容（滑动窗口）
  const [loadedContents, setLoadedContents] = useState<Map<string, string>>(new Map())

  // 设置弹窗状态
  const [showNovelSettings, setShowNovelSettings] = useState(false)
  const [novelSettingsPath, setNovelSettingsPath] = useState('')
  const [showRoleSettings, setShowRoleSettings] = useState(false)
  const [roleSettingsPath, setRoleSettingsPath] = useState('')

  // 章节数据引用
  const chapterDataRef = useRef<ChapterFile | null>(null)
  useEffect(() => {
    chapterDataRef.current = chapterData
  }, [chapterData])

  // 角色数据引用
  const roleDataRef = useRef<RoleFile | null>(null)
  useEffect(() => {
    roleDataRef.current = roleData
  }, [roleData])

  // region 文件操作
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
  // endregion

  // region 滑动窗口管理
  const calculateWindowRange = (totalChapters: number, currentIndex: number): number[] => {
    const range: number[] = []
    for (let i = currentIndex - 2; i <= currentIndex + 2; i++) {
      if (i >= 0 && i < totalChapters) {
        range.push(i)
      }
    }
    return range
  }

  const loadChapterContent = useCallback(async (novelPath: string, chapterInfo: ChapterInfo): Promise<string | null> => {
    try {
      const filePath = `${novelPath}/${chapterInfo.file}`
      const content = await handleReadFile(filePath)
      return content
    } catch (error) {
      console.error('加载章节内容失败:', error)
      return null
    }
  }, [])

  const updateSlidingWindow = useCallback(async (novelPath: string, chapterList: ChapterInfo[], currentIndex: number) => {
    const neededIndices = calculateWindowRange(chapterList.length, currentIndex)

    setLoadedContents(prev => {
      const newMap = new Map(prev)
      const currentIds = new Set(newMap.keys())

      // 卸载不在窗口内的章节
      for (const id of currentIds) {
        if (!neededIndices.some(i => chapterList[i]?.id === id)) {
          newMap.delete(id)
        }
      }

      return newMap
    })

    // 加载新章节
    for (const idx of neededIndices) {
      const chapterInfo = chapterList[idx]
      if (chapterInfo && !loadedContents.has(chapterInfo.id)) {
        const content = await loadChapterContent(novelPath, chapterInfo)
        if (content) {
          setLoadedContents(prev => {
            const newMap = new Map(prev)
            newMap.set(chapterInfo.id, content)
            return newMap
          })
        }
      }
    }
  }, [loadChapterContent, loadedContents])
  // endregion

  // region 小说操作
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

  const openNovel = useCallback(async (folderPath: string): Promise<void> => {
    try {
      // 检查是否为章节文件夹
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const result = await window.api.checkChapterFolder(folderPath)
      if (!result.isChapterFolder || !result.chapterFilePath) {
        message.error('该文件夹不是小说文件夹')
        return
      }

      // 检查是否已打开
      const existingTab = tabs.find(t => t.type === 'novel' && t.novelPath === folderPath)
      if (existingTab) {
        setActiveTabKey(existingTab.key)
        return
      }

      // 读取 .chapter 文件
      const content = await handleReadFile(result.chapterFilePath)
      const data: ChapterFile = JSON.parse(content)

      if (!data.volumes) {
        data.volumes = []
      }

      setChapterData(data)

      // 确定要打开的章节
      let targetIndex = 0
      if (data.currentChapterId) {
        const found = findChapterIndexById(data, data.currentChapterId)
        if (found) {
          targetIndex = found.index
        }
      }

      const allChapters = getFlatChapterList(data)

      if (allChapters.length === 0) {
        // 小说没有章节，只创建小说 tab
        const newTab: EditTab = {
          key: `novel-${Date.now()}`,
          type: 'novel',
          title: data.name,
          novelPath: folderPath,
          chapterFilePath: result.chapterFilePath,
          chapterData: data
        }
        setTabs(prev => [...prev, newTab])
        setActiveTabKey(newTab.key)
        return
      }

      // 预加载滑动窗口内的章节
      const neededIndices = calculateWindowRange(allChapters.length, targetIndex)
      const newLoadedContents = new Map<string, string>()

      for (const idx of neededIndices) {
        const chapterInfo = allChapters[idx]
        const content = await loadChapterContent(folderPath, chapterInfo)
        if (content) {
          newLoadedContents.set(chapterInfo.id, content)
        }
      }

      setLoadedContents(newLoadedContents)

      // 创建小说 Tab
      const novelTabKey = `novel-${folderPath}`
      const novelTab: EditTab = {
        key: novelTabKey,
        type: 'novel',
        title: data.name,
        novelPath: folderPath,
        chapterFilePath: result.chapterFilePath,
        chapterData: data
      }

      // 创建第一个章节 Tab
      const targetChapter = allChapters[targetIndex]
      const chapterTab: EditTab = {
        key: `chapter-${targetChapter.id}`,
        type: 'chapter',
        title: targetChapter.title,
        novelPath: folderPath,
        chapterId: targetChapter.id,
        chapterFile: targetChapter.file,
        chapterInfo: targetChapter
      }

      setTabs(prev => [...prev, novelTab, chapterTab])
      setActiveTabKey(chapterTab.key)

      // 保存当前章节
      saveCurrentChapterId(result.chapterFilePath, targetChapter.id)
    } catch (error) {
      message.error('打开小说失败')
      console.error(error)
    }
  }, [tabs, loadChapterContent, saveCurrentChapterId])

  const selectChapter = useCallback((chapterInfo: ChapterInfo, novelPath: string, chapterFilePath: string) => {
    // 检查是否已打开该章节
    const existingTab = tabs.find(t => t.type === 'chapter' && t.chapterId === chapterInfo.id)
    if (existingTab) {
      setActiveTabKey(existingTab.key)
      return
    }

    const chapterTab: EditTab = {
      key: `chapter-${chapterInfo.id}`,
      type: 'chapter',
      title: chapterInfo.title,
      novelPath: novelPath,
      chapterId: chapterInfo.id,
      chapterFile: chapterInfo.file,
      chapterInfo: chapterInfo
    }

    setTabs(prev => [...prev, chapterTab])
    setActiveTabKey(chapterTab.key)

    // 更新滑动窗口
    if (chapterDataRef.current) {
      const allChapters = getFlatChapterList(chapterDataRef.current)
      const currentIndex = allChapters.findIndex(c => c.id === chapterInfo.id)
      updateSlidingWindow(novelPath, allChapters, currentIndex)
    }

    // 保存当前章节
    saveCurrentChapterId(chapterFilePath, chapterInfo.id)
  }, [tabs, updateSlidingWindow, saveCurrentChapterId])

  const saveChapter = useCallback(async (chapterId: string, content: string): Promise<boolean> => {
    try {
      const chapterTab = tabs.find(t => t.chapterId === chapterId)
      if (!chapterTab || !chapterTab.novelPath || !chapterTab.chapterFile) {
        return false
      }

      const filePath = `${chapterTab.novelPath}/${chapterTab.chapterFile}`
      await handleSaveFile(filePath, content)

      // 更新本地缓存
      setLoadedContents(prev => {
        const newMap = new Map(prev)
        newMap.set(chapterId, content)
        return newMap
      })

      return true
    } catch {
      return false
    }
  }, [tabs])
  // endregion

  // region 角色操作
  const finishOpenRole = (data: RoleFile, actualFilePath: string, roleName: string) => {
    setRoleData(data)

    const roleTab: EditTab = {
      key: `role-${actualFilePath}`,
      type: 'role',
      title: roleName,
      rolePath: actualFilePath.replace(/\.role$/, ''),
      roleFilePath: actualFilePath,
      roleData: data
    }

    // 检查是否已打开
    const existingTab = tabs.find(t => t.type === 'role' && t.roleFilePath === actualFilePath)
    if (existingTab) {
      setActiveTabKey(existingTab.key)
      return
    }

    setTabs(prev => [...prev, roleTab])
    setActiveTabKey(roleTab.key)
  }

  const openRole = useCallback(async (roleFilePath: string): Promise<void> => {
    try {
      // 检查是否已打开
      const existingTab = tabs.find(t => t.type === 'role' && t.roleFilePath === roleFilePath)
      if (existingTab) {
        setActiveTabKey(existingTab.key)
        return
      }

      let content: string
      let actualFilePath = roleFilePath

      const fileName = actualFilePath.split('/').pop() || '角色库'
      const roleName = fileName.replace(/\.role$/, '')

      try {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        content = await window.api.readFile(actualFilePath)
      } catch {
        const newRoleFile = createDefaultRoleFile(roleName)
        content = JSON.stringify(newRoleFile, null, 2)
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        await window.api.saveFile(actualFilePath, content)
      }

      let data: RoleFile
      const trimmedContent = content.trim()

      if (!trimmedContent) {
        Modal.confirm({
          title: '角色文件为空',
          content: (
            <div>
              <p>角色文件 "{fileName}" 为空。</p>
              <p className='mt-2'>是否初始化为新的角色文件？</p>
            </div>
          ),
          okText: '初始化',
          cancelText: '取消',
          onOk: async () => {
            const newRoleFile = createDefaultRoleFile(roleName)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await window.api.saveFile(actualFilePath, JSON.stringify(newRoleFile, null, 2))
            finishOpenRole(newRoleFile, actualFilePath, roleName)
          }
        })
        return
      }

      try {
        data = JSON.parse(trimmedContent)
      } catch {
        Modal.confirm({
          title: '角色文件 JSON 格式无效',
          content: (
            <div>
              <p>角色文件 "{fileName}" 的 JSON 格式无效，无法解析。</p>
              <p className='mt-2 text-orange-600'>建议：</p>
              <ul className='list-disc list-inside mt-1 text-sm text-gray-600'>
                <li>使用文本编辑器打开文件进行修复</li>
                <li>检查是否有语法错误</li>
                <li>可在社区寻求帮助</li>
              </ul>
              <p className='mt-3 text-red-600'>警告：如果选择"重新初始化"，原文件内容将被覆盖！</p>
            </div>
          ),
          okText: '重新初始化（谨慎）',
          okButtonProps: { danger: true },
          cancelText: '取消，不打开',
          onOk: async () => {
            const newRoleFile = createDefaultRoleFile(roleName)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await window.api.saveFile(actualFilePath, JSON.stringify(newRoleFile, null, 2))
            finishOpenRole(newRoleFile, actualFilePath, roleName)
          }
        })
        return
      }

      // 确保必要字段存在
      if (!data.name) data.name = roleName
      if (!data.description) data.description = ''
      if (!data.attributes) data.attributes = ['身高:cm', '体重:kg', '血型:', '星座:', '民族:', '籍贯:', '职业:', '爱好:']
      if (!data.roles) data.roles = []
      if (!data.currentRoleId) data.currentRoleId = undefined

      finishOpenRole(data, actualFilePath, roleName)
    } catch (error) {
      message.error('打开角色文件失败')
      console.error(error)
    }
  }, [tabs])

  const selectRole = useCallback((role: Role, roleFilePath: string, roleData: RoleFile) => {
    const tabKey = `role-${roleFilePath}`
    const tab = tabs.find(t => t.key === tabKey)
    if (tab) {
      // 更新当前选中的角色
      const updatedData = { ...roleData, currentRoleId: role.id }
      setTabs(prev => prev.map(t =>
        t.key === tabKey ? { ...t, roleData: updatedData, role } : t
      ))
      setRoleData(updatedData)
    }
  }, [tabs])

  const saveRole = useCallback(async (role: Role): Promise<boolean> => {
    const roleTab = tabs.find(t => t.type === 'role' && t.roleFilePath === t.roleFilePath)
    if (!roleTab || !roleDataRef.current) return false

    try {
      const updatedData = {
        ...roleDataRef.current,
        roles: roleDataRef.current.roles.map(r => r.id === role.id ? role : r)
      }

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const success = await window.api.updateChapterFile(
        roleTab.roleFilePath!,
        JSON.stringify(updatedData, null, 2)
      )

      if (success) {
        setRoleData(updatedData)
        setTabs(prev => prev.map(t =>
          t.key === roleTab.key ? { ...t, roleData: updatedData } : t
        ))
      }
      return success
    } catch (error) {
      console.error('保存角色失败:', error)
      return false
    }
  }, [tabs])

  const updateRoleFile = useCallback(async (updatedData: RoleFile): Promise<boolean> => {
    const roleTab = tabs.find(t => t.type === 'role' && t.roleFilePath === t.roleFilePath)
    if (!roleTab) return false

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const success = await window.api.updateChapterFile(
        roleTab.roleFilePath!,
        JSON.stringify(updatedData, null, 2)
      )

      if (success) {
        setRoleData(updatedData)
        setTabs(prev => prev.map(t =>
          t.key === roleTab.key ? { ...t, roleData: updatedData } : t
        ))
      }
      return success
    } catch (error) {
      console.error('保存角色设置失败:', error)
      return false
    }
  }, [tabs])
  // endregion

  // region 文件操作
  const openFile = useCallback((fileNode: TreeDataNode) => {
    const filename = typeof fileNode.title === 'string' ? fileNode.title : ''
    const filepath = typeof fileNode.key === 'string' ? fileNode.key : ''

    // 检查是否已打开
    const existingTab = tabs.find(t => t.filePath === filepath)
    if (existingTab) {
      setActiveTabKey(existingTab.key)
      return
    }

    if (fileNode.isLeaf && filename.endsWith('.md')) {
      const newTab: EditTab = {
        key: `file-${filepath}`,
        type: 'file',
        title: filename,
        filePath: filepath
      }

      setTabs(prev => [...prev, newTab])
      setActiveTabKey(newTab.key)
    }
  }, [tabs])
  // endregion

  // region Tab 关闭
  const closeTab = useCallback((targetKey: string) => {
    setTabs(prev => {
      const newTabs = prev.filter(t => t.key !== targetKey)
      if (activeTabKey === targetKey && newTabs.length > 0) {
        setActiveTabKey(newTabs[newTabs.length - 1].key)
      } else if (newTabs.length === 0) {
        setActiveTabKey(undefined)
      }
      return newTabs
    })
  }, [activeTabKey])

  const onTabEdit: TabsProps['onEdit'] = useCallback((targetKey, action) => {
    if (action === 'remove') {
      closeTab(targetKey as string)
    }
  }, [closeTab])
  // endregion

  // region 事件监听
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    core.bus.on('explorer:open-novel', openNovel)
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    core.bus.on('explorer:open-role', openRole)
    core.bus.on('explorer:file:click', openFile)

    return () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.off('explorer:open-novel', openNovel)
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.off('explorer:open-role', openRole)
      core.bus.off('explorer:file:click', openFile)
    }
  }, [openNovel, openRole, openFile])
  // endregion

  // 获取当前活动 Tab
  const activeTab = tabs.find(t => t.key === activeTabKey)

  // 渲染 Tab 内容
  const renderTabContent = (tab: EditTab): JSX.Element => {
    switch (tab.type) {
      case 'novel':
        return (
          <div className='h-full flex flex-col'>
            <div className='p-4 bg-cyan-50 border-b border-cyan-100'>
              <h2 className='text-lg font-medium text-cyan-700'>{tab.chapterData?.name}</h2>
              {tab.chapterData?.description && (
                <p className='text-sm text-gray-600 mt-1'>{tab.chapterData.description}</p>
              )}
              <div className='mt-2 flex gap-2'>
                <Button size='small' onClick={() => {
                  setNovelSettingsPath(tab.chapterFilePath!)
                  setShowNovelSettings(true)
                }}>
                  小说设置
                </Button>
              </div>
            </div>
            <div className='flex-1 overflow-auto p-4'>
              {tab.chapterData?.volumes && tab.chapterData.volumes.length > 0 ? (
                tab.chapterData.volumes.map((volume, vIdx) => (
                  <div key={vIdx} className='mb-4'>
                    <h3 className='font-medium text-gray-700 mb-2'>{volume.name}</h3>
                    <ul className='space-y-1'>
                      {volume.chapters.map((chapter, cIdx) => (
                        <li key={cIdx}>
                          <Button
                            type='link'
                            size='small'
                            onClick={() => selectChapter(chapter, tab.novelPath!, tab.chapterFilePath!)}
                          >
                            {chapter.title}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              ) : (
                <Empty description='暂无章节，请右键小说文件夹添加章节' />
              )}
            </div>
          </div>
        )

      case 'chapter':
        return (
          <NovelEditor
            novelPath={tab.novelPath!}
            chapterInfo={tab.chapterInfo!}
            initialContent={loadedContents.get(tab.chapterId!) || ''}
            onSave={saveChapter}
            onContentChange={() => {}}
          />
        )

      case 'role':
        const currentRole = tab.roleData?.roles.find(r => r.id === tab.roleData?.currentRoleId)
        return (
          <div className='h-full flex flex-col'>
            <div className='p-4 bg-purple-50 border-b border-purple-100'>
              <h2 className='text-lg font-medium text-purple-700'>{tab.roleData?.name}</h2>
              {tab.roleData?.description && (
                <p className='text-sm text-gray-600 mt-1'>{tab.roleData.description}</p>
              )}
              <div className='mt-2 flex gap-2'>
                <Button size='small' onClick={() => {
                  setRoleSettingsPath(tab.roleFilePath!)
                  setShowRoleSettings(true)
                }}>
                  角色设置
                </Button>
                <Button size='small' onClick={() => {
                  // 添加新角色
                  if (tab.roleData) {
                    const newRole: Role = {
                      id: `role_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
                      code: '',
                      name: '新角色',
                      gender: '',
                      birthday: '',
                      avatar: '',
                      attributes: [],
                      images: [],
                      timeline: []
                    }
                    const updatedData = {
                      ...tab.roleData,
                      roles: [...tab.roleData.roles, newRole],
                      currentRoleId: newRole.id
                    }
                    updateRoleFile(updatedData)
                  }
                }}>
                  添加角色
                </Button>
              </div>
            </div>
            {/* 角色列表 */}
            {tab.roleData?.roles && tab.roleData.roles.length > 0 && (
              <div className='p-4 border-b border-gray-200'>
                <div className='flex flex-wrap gap-2'>
                  {tab.roleData.roles.map(role => (
                    <Button
                      key={role.id}
                      type={role.id === tab.roleData?.currentRoleId ? 'primary' : 'default'}
                      size='small'
                      onClick={() => selectRole(role, tab.roleFilePath!, tab.roleData!)}
                    >
                      {role.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {/* 角色编辑器 */}
            <div className='flex-1 overflow-auto'>
              {currentRole ? (
                <RoleEditor
                  role={currentRole}
                  roleFile={tab.roleData!}
                  rolePath={tab.rolePath || ''}
                  onSave={saveRole}
                  onUpdateRoleFile={updateRoleFile}
                />
              ) : (
                <Empty description='请添加或选择一个角色' />
              )}
            </div>
          </div>
        )

      case 'file':
        return (
          <Editor
            currentKey={tab.filePath!}
            filename={tab.title}
            filepath={tab.filePath!}
            onReadFile={handleReadFile}
            onSaveFile={handleSaveFile}
            onUpdate={(filename, key, _, updated) => {
              setTabs(prev => prev.map(t =>
                t.key === key ? { ...t, title: filename } : t
              ))
            }}
          />
        )

      default:
        return <Empty description='未知内容' />
    }
  }

  // 获取 Tab 图标
  const getTabIcon = (type: TabType) => {
    switch (type) {
      case 'novel': return <BookOutlined />
      case 'chapter': return <BookOutlined className='text-cyan-500' />
      case 'role': return <TeamOutlined />
      case 'file': return <FileTextOutlined />
      default: return <FileTextOutlined />
    }
  }

  return (
    <div className='h-full w-full flex'>
      {/* 主编辑区 */}
      <div className='flex-1 flex flex-col'>
        {tabs.length > 0 ? (
          <Tabs
            className='h-full'
            activeKey={activeTabKey}
            onChange={setActiveTabKey}
            onEdit={onTabEdit}
            type='editable-card'
            hideAdd={true}
            items={tabs.map(tab => ({
              key: tab.key,
              label: (
                <span>
                  <span className='mr-1'>{getTabIcon(tab.type)}</span>
                  {tab.title}
                </span>
              ),
              children: renderTabContent(tab)
            }))}
          />
        ) : (
          <div className='h-full flex items-center justify-center text-gray-400'>
            <Empty description='从左侧资源管理器打开文件开始编辑' />
          </div>
        )}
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

      {/* 角色设置弹窗 */}
      <RoleSettings
        open={showRoleSettings}
        roleFilePath={roleSettingsPath}
        onClose={() => setShowRoleSettings(false)}
        onSave={updateRoleFile}
      />
    </div>
  )
}
