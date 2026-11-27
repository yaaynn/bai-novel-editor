import { JSX, useEffect, useState, useCallback, useRef } from 'react'
import { Tabs, TabsProps, TreeDataNode, message, Empty, Modal, Button } from 'antd'
import { Editor } from './Editor'
import { NovelEditorWithSidebar, NovelSidebarHandle } from './NovelEditorWithSidebar'
import { LoreLibrary, type LoreOpenRequest } from './LoreLibrary'
import { NovelSettings } from './NovelSettings'
import { RoleEditor } from './RoleEditor'
import { RoleSettings } from './RoleSettings'
import { useCore } from '../providers/CoreProvider'
import { useLore } from '../providers/LoreProvider'
import { ChapterInfo, ChapterFile, getFlatChapterList, findChapterIndexById } from '../types/novel'
import { Role, RoleFile, createDefaultRoleFile } from '../types/role'
import type { ExportFormat } from '../../../utils/novel-export'
import {
  BookOutlined,
  TeamOutlined,
  FileTextOutlined,
  TagsOutlined
} from '@ant-design/icons'

// Tab 类型
export type TabType = 'novel' | 'role' | 'chapter' | 'file' | 'lore'

// 统一的 Tab 项
export interface EditTab {
  key: string
  type: TabType
  title: string
  novelPath?: string
  /** 小说文件夹下 .chapter 索引文件的完整路径（novel 类型 Tab 使用） */
  chapterFilePath?: string
  rolePath?: string
  roleFilePath?: string
  chapterId?: string
  chapterFile?: string
  filePath?: string
  chapterData?: ChapterFile
  roleData?: RoleFile
  chapterInfo?: ChapterInfo
  role?: Role
  /** Tab 内是否存在未保存的修改（关闭前用于提示） */
  dirty?: boolean
}

export const MainEditWindow = (): JSX.Element => {
  const { core } = useCore()
  // 设定库的待保存状态：关窗前需要一起落盘
  const { pending: lorePending, flushSave: flushLoreSave } = useLore()

  // 所有打开的 Tab
  const [tabs, setTabs] = useState<EditTab[]>([])
  const [activeTabKey, setActiveTabKey] = useState<string>()

  // 已加载的章节内容（滑动窗口）
  const [loadedContents, setLoadedContents] = useState<Map<string, string>>(new Map())

  // 设置弹窗状态
  const [showNovelSettings, setShowNovelSettings] = useState(false)
  const [novelSettingsPath, setNovelSettingsPath] = useState('')
  const [showRoleSettings, setShowRoleSettings] = useState(false)
  const [roleSettingsPath, setRoleSettingsPath] = useState('')

  // 章节内容缓存引用：滑动窗口判断“是否已加载”时读取最新值，避免闭包过期
  const loadedContentsRef = useRef<Map<string, string>>(new Map())
  useEffect(() => {
    loadedContentsRef.current = loadedContents
  }, [loadedContents])

  // .chapter 索引文件的写队列：同一文件的读-改-写与元数据保存串行执行，避免互相覆盖
  const chapterFileQueueRef = useRef<Map<string, Promise<void>>>(new Map())

  // 各小说 Tab 侧栏的句柄：顶部菜单保存章节时按 Tab key 精确调用
  const novelSidebarHandles = useRef<Map<string, NovelSidebarHandle>>(new Map())

  // 关窗保护：待处理的未保存标签页（非 null 时显示确认弹窗）
  const [closeRequestTabs, setCloseRequestTabs] = useState<{ key: string; title: string }[] | null>(null)
  // 本次关闭的来源：关闭窗口 or 退出应用（仅影响按钮文案）
  const [closeIsQuit, setCloseIsQuit] = useState(false)
  // 是否正在执行“保存并退出”
  const [closeSaving, setCloseSaving] = useState(false)

  // 设定库打开请求：type 用于定位分类，nonce 保证重复点击同一入口也能刷新筛选
  const [loreOpenRequest, setLoreOpenRequest] = useState<LoreOpenRequest>({ nonce: 0 })
  // 导出格式选择弹窗（顶部菜单直接按格式导出，快捷键打开此弹窗选择格式）
  const [exportPickerOpen, setExportPickerOpen] = useState(false)
  // “重新加载”确认弹窗：存在未保存修改时先确认，避免内容丢失
  const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false)

  /** 把任务排入指定 .chapter 文件的串行队列，返回任务自身的结果 */
  const runChapterFileTask = useCallback(<T,>(chapterFilePath: string, task: () => Promise<T>): Promise<T> => {
    const previous = chapterFileQueueRef.current.get(chapterFilePath) ?? Promise.resolve()
    const result = previous.catch(() => {}).then(task)
    // 队列只关心“任务是否结束”，其成功与否由调用方自行处理
    chapterFileQueueRef.current.set(
      chapterFilePath,
      result.then(() => {}, () => {})
    )
    return result
  }, [])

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
    const neededIds = new Set(neededIndices.map(i => chapterList[i]?.id).filter(Boolean) as string[])
    // 只清理“当前小说”中已滑出窗口的章节，避免误删其他小说的缓存导致编辑器重新读盘
    const novelChapterIds = new Set(chapterList.map(c => c.id))

    setLoadedContents(prev => {
      const newMap = new Map(prev)

      // 卸载当前小说中不在窗口内的章节
      for (const id of novelChapterIds) {
        if (!neededIds.has(id)) {
          newMap.delete(id)
        }
      }

      return newMap
    })

    // 加载新章节
    for (const idx of neededIndices) {
      const chapterInfo = chapterList[idx]
      if (chapterInfo && !loadedContentsRef.current.has(chapterInfo.id)) {
        const content = await loadChapterContent(novelPath, chapterInfo)
        if (content) {
          // 同步更新引用，避免同一轮循环里重复读取同一章节
          loadedContentsRef.current.set(chapterInfo.id, content)
          setLoadedContents(prev => {
            const newMap = new Map(prev)
            newMap.set(chapterInfo.id, content)
            return newMap
          })
        }
      }
    }
  }, [loadChapterContent])
  // endregion

  // region 小说操作
  const saveCurrentChapterId = useCallback(async (chapterFilePath: string, chapterId: string) => {
    try {
      // 读-改-写放入串行队列，避免与刚发生的元数据保存相互覆盖
      await runChapterFileTask(chapterFilePath, async () => {
        const content = await handleReadFile(chapterFilePath)
        const data = JSON.parse(content) as ChapterFile
        if (data.currentChapterId !== chapterId) {
          data.currentChapterId = chapterId
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          await window.api.updateChapterFile(chapterFilePath, JSON.stringify(data, null, 2))
        }
      })

      // 同步内存中的当前章节，避免之后保存元数据时把记录回退成旧值
      setTabs(prev => prev.map(t =>
        t.chapterFilePath === chapterFilePath && t.chapterData
          ? { ...t, chapterData: { ...t.chapterData, currentChapterId: chapterId } }
          : t
      ))
    } catch (error) {
      console.error('保存当前章节失败:', error)
    }
  }, [runChapterFileTask])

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

      // 确定要打开的章节
      let targetIndex = 0
      if (data.currentChapterId) {
        const found = findChapterIndexById(data, data.currentChapterId)
        if (found) {
          targetIndex = found.index
        }
      }

      const allChapters = getFlatChapterList(data)

      // 小说 Tab：章节列表与切换统一由侧栏承担，不再为每个章节单独创建 Tab
      const novelTab: EditTab = {
        key: `novel-${folderPath}`,
        type: 'novel',
        title: data.name,
        novelPath: folderPath,
        chapterFilePath: result.chapterFilePath,
        chapterData: data
      }

      setTabs(prev => [...prev, novelTab])
      setActiveTabKey(novelTab.key)

      const targetChapter = allChapters[targetIndex]
      if (targetChapter) {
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

        // 合并到缓存（不清空其他小说已加载的章节）
        loadedContentsRef.current = new Map([...loadedContentsRef.current, ...newLoadedContents])
        setLoadedContents(prev => new Map([...prev, ...newLoadedContents]))

        // 保存当前章节
        saveCurrentChapterId(result.chapterFilePath, targetChapter.id)
      }
    } catch (error) {
      message.error('打开小说失败')
      console.error(error)
    }
  }, [tabs, loadChapterContent, saveCurrentChapterId])

  const selectChapter = useCallback((chapterInfo: ChapterInfo, novelPath: string, chapterFilePath: string) => {
    // 章节在小说 Tab 的侧栏内切换，这里只维护滑动窗口和“当前章节”记录
    // 注意：按 novelPath 定位对应小说 Tab 的数据，避免多本小说同时打开时相互串数据
    const novelTab = tabs.find(t => t.type === 'novel' && t.novelPath === novelPath)
    if (novelTab?.chapterData) {
      const allChapters = getFlatChapterList(novelTab.chapterData)
      const currentIndex = allChapters.findIndex(c => c.id === chapterInfo.id)
      if (currentIndex >= 0) {
        updateSlidingWindow(novelPath, allChapters, currentIndex)
      }
    }

    // 保存当前章节
    saveCurrentChapterId(chapterFilePath, chapterInfo.id)
  }, [tabs, updateSlidingWindow, saveCurrentChapterId])

  const saveChapter = useCallback(async (chapterId: string, content: string): Promise<boolean> => {
    try {
      // 章节归属小说 Tab：在已打开小说的章节索引中定位源文件
      for (const tab of tabs) {
        if (tab.type !== 'novel' || !tab.novelPath || !tab.chapterData) continue

        const chapterInfo = getFlatChapterList(tab.chapterData).find(c => c.id === chapterId)
        if (!chapterInfo) continue

        await handleSaveFile(`${tab.novelPath}/${chapterInfo.file}`, content)

        // 更新本地缓存
        setLoadedContents(prev => {
          const newMap = new Map(prev)
          newMap.set(chapterId, content)
          return newMap
        })

        return true
      }

      return false
    } catch {
      return false
    }
  }, [tabs])
  // endregion

  // region 角色操作
  const finishOpenRole = (data: RoleFile, actualFilePath: string, roleName: string): void => {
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
      const actualFilePath = roleFilePath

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
              <p>角色文件「{fileName}」为空。</p>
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
              <p>角色文件「{fileName}」的 JSON 格式无效，无法解析。</p>
              <p className='mt-2 text-orange-600'>建议：</p>
              <ul className='list-disc list-inside mt-1 text-sm text-gray-600'>
                <li>使用文本编辑器打开文件进行修复</li>
                <li>检查是否有语法错误</li>
                <li>可在社区寻求帮助</li>
              </ul>
              <p className='mt-3 text-red-600'>警告：如果选择「重新初始化」，原文件内容将被覆盖！</p>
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
    }
  }, [tabs])

  const saveRole = useCallback(async (role: Role): Promise<boolean> => {
    // 通过“哪个 Tab 的角色库包含该角色”定位角色文件，避免写错目标文件
    const roleTab = tabs.find(t => t.type === 'role' && t.roleData?.roles.some(r => r.id === role.id))
    // 直接使用该 Tab 自身的数据，避免多标签时用到别的角色库
    if (!roleTab || !roleTab.roleData) return false

    try {
      const updatedData = {
        ...roleTab.roleData,
        roles: roleTab.roleData.roles.map(r => r.id === role.id ? role : r)
      }

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const success = await window.api.updateChapterFile(
        roleTab.roleFilePath!,
        JSON.stringify(updatedData, null, 2)
      )

      if (success) {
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

  /** 保存角色库设置：按传入的角色文件路径精确写回，避免多标签写错文件 */
  const updateRoleFile = useCallback(async (roleFilePath: string, updatedData: RoleFile): Promise<boolean> => {
    const roleTab = tabs.find(t => t.type === 'role' && t.roleFilePath === roleFilePath)
    if (!roleTab) return false

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const success = await window.api.updateChapterFile(
        roleFilePath,
        JSON.stringify(updatedData, null, 2)
      )

      if (success) {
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
  /** 真正移除 Tab，并处理激活项切换 */
  const removeTab = useCallback((targetKey: string) => {
    const newTabs = tabs.filter(t => t.key !== targetKey)
    setTabs(newTabs)
    if (activeTabKey === targetKey) {
      setActiveTabKey(newTabs.length > 0 ? newTabs[newTabs.length - 1].key : undefined)
    }
  }, [tabs, activeTabKey])

  /** 关闭 Tab：存在未保存修改时先确认 */
  const closeTab = useCallback((targetKey: string) => {
    const tab = tabs.find(t => t.key === targetKey)
    if (!tab) return

    // 有未保存修改时提示，避免直接丢弃内容
    if (tab.dirty) {
      Modal.confirm({
        title: '有未保存的修改',
        content: `关闭「${tab.title}」后，未保存的修改将丢失。`,
        okText: '仍然关闭',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => removeTab(targetKey)
      })
      return
    }

    removeTab(targetKey)
  }, [tabs, removeTab])

  /** 打开导出格式选择弹窗：快捷键与原生菜单共用 */
  const openExportPicker = useCallback((): void => {
    // 仅在当前标签页为小说时允许导出
    const tab = tabs.find(t => t.key === activeTabKey)
    if (!tab || tab.type !== 'novel') {
      message.info('请先打开要导出的小说')
      return
    }
    setExportPickerOpen(true)
  }, [tabs, activeTabKey])

  /** 导出当前激活的小说标签页：顶部菜单与快捷键共用 */
  const exportActiveNovel = useCallback((format: ExportFormat): void => {
    if (!activeTabKey) {
      message.info('请先打开要导出的小说')
      return
    }
    const tab = tabs.find(t => t.key === activeTabKey)
    if (!tab || tab.type !== 'novel') {
      message.info('请先打开要导出的小说')
      return
    }

    const handle = novelSidebarHandles.current.get(tab.key)
    if (!handle) {
      message.error('导出失败：未找到小说编辑器')
      return
    }

    void handle.exportNovel(format)
  }, [activeTabKey, tabs])

  // 顶部菜单命令：保存当前章节 / 关闭当前标签页 / 导出当前小说
  useEffect(() => {
    const handleMenuSave = (): void => {
      if (!activeTabKey) return
      const tab = tabs.find(t => t.key === activeTabKey)
      if (!tab) return

      if (tab.type === 'novel') {
        // 小说 Tab 交给侧栏句柄保存当前章节
        void novelSidebarHandles.current.get(tab.key)?.save()
      } else {
        message.info('当前标签页请使用 Ctrl/Cmd+S 保存')
      }
    }

    const handleMenuCloseTab = (): void => {
      if (activeTabKey) closeTab(activeTabKey)
    }

    const handleMenuExport = (format: ExportFormat): void => {
      exportActiveNovel(format)
    }

    const handleMenuExportPicker = (): void => {
      openExportPicker()
    }

    const handleMenuReload = (): void => {
      // 有未保存修改时先确认，避免重新加载丢失内容
      if (tabs.some(t => t.dirty)) {
        setReloadConfirmOpen(true)
        return
      }
      void window.api.windowCommand('reload')
    }

    core.bus.on('menu:save', handleMenuSave)
    core.bus.on('menu:close-tab', handleMenuCloseTab)
    core.bus.on('menu:export', handleMenuExport)
    core.bus.on('menu:export-picker', handleMenuExportPicker)
    core.bus.on('menu:reload', handleMenuReload)
    return (): void => {
      core.bus.off('menu:save', handleMenuSave)
      core.bus.off('menu:close-tab', handleMenuCloseTab)
      core.bus.off('menu:export', handleMenuExport)
      core.bus.off('menu:export-picker', handleMenuExportPicker)
      core.bus.off('menu:reload', handleMenuReload)
    }
  }, [activeTabKey, tabs, closeTab, core, exportActiveNovel, openExportPicker])

  // 快捷键 Ctrl/Cmd + Shift + E：打开导出格式选择弹窗
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return
      if (event.key.toLowerCase() !== 'e') return
      event.preventDefault()
      openExportPicker()
    }

    window.addEventListener('keydown', handleKeyDown)
    return (): void => window.removeEventListener('keydown', handleKeyDown)
  }, [openExportPicker])

  // region 关窗保护
  // 主进程在关闭窗口/退出应用前发来请求：有未保存修改则弹窗确认，否则直接放行
  useEffect(() => {
    const unsubscribe = window.api.onCloseRequested((reason) => {
      const dirtyTabs = tabs.filter(t => t.dirty)
      const actionName = reason === 'quit' ? '退出' : '关闭'

      if (dirtyTabs.length === 0) {
        // 没有未保存的章节时，还需要确保设定库的防抖修改已经落盘
        void (async () => {
          if (lorePending) {
            const loreSaved = await flushLoreSave()
            if (!loreSaved) {
              message.error(`设定库保存失败，已取消${actionName}`)
              await window.api.cancelClose()
              return
            }
          }
          await window.api.confirmClose()
        })()
        return
      }

      setCloseIsQuit(reason === 'quit')
      setCloseRequestTabs(dirtyTabs.map(t => ({ key: t.key, title: t.title })))
    })

    return unsubscribe
  }, [tabs, lorePending, flushLoreSave])

  /** 保存所有待关闭的未保存标签页，然后放行关闭 */
  const handleSaveAndClose = async (): Promise<void> => {
    if (!closeRequestTabs) return

    setCloseSaving(true)
    try {
      for (const item of closeRequestTabs) {
        const handle = novelSidebarHandles.current.get(item.key)
        if (!handle) {
          // 句柄缺失时不能保证内容已保存，取消退出避免丢内容
          message.error(`无法保存「${item.title}」，已取消${closeIsQuit ? '退出' : '关闭'}`)
          return
        }

        const saved = await handle.save()
        if (!saved) {
          message.error(`保存「${item.title}」失败，已取消${closeIsQuit ? '退出' : '关闭'}`)
          return
        }
      }

      // 设定库若有防抖中的修改，退出前一起保存
      const loreSaved = await flushLoreSave()
      if (!loreSaved) {
        message.error(`保存设定库失败，已取消${closeIsQuit ? '退出' : '关闭'}`)
        return
      }

      await window.api.confirmClose()
    } finally {
      setCloseSaving(false)
    }
  }

  /** 取消退出：通知主进程复位状态并关闭弹窗 */
  const handleCancelClose = async (): Promise<void> => {
    setCloseRequestTabs(null)
    await window.api.cancelClose()
  }
  // endregion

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

    // 打开设定库：单例标签页，已存在时只切换并定位分类
    const handleLoreOpen = (payload: { type?: string }): void => {
      setLoreOpenRequest({ type: payload?.type, nonce: Date.now() })
      setTabs((prev) =>
        prev.some((tab) => tab.type === 'lore')
          ? prev
          : [...prev, { key: 'lore-library', type: 'lore', title: '设定库' }]
      )
      setActiveTabKey('lore-library')
    }
    core.bus.on('lore:open', handleLoreOpen)

    return () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.off('explorer:open-novel', openNovel)
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.off('explorer:open-role', openRole)
      core.bus.off('explorer:file:click', openFile)
      core.bus.off('lore:open', handleLoreOpen)
    }
  }, [openNovel, openRole, openFile])
  // endregion

  // 渲染 Tab 内容
  const renderTabContent = (tab: EditTab): JSX.Element => {
    switch (tab.type) {
      case 'novel':
        return (
          <div className='h-full'>
            <NovelEditorWithSidebar
              // 登记句柄，供顶部菜单“保存当前章节”调用
              ref={(instance) => {
                if (instance) {
                  novelSidebarHandles.current.set(tab.key, instance)
                } else {
                  novelSidebarHandles.current.delete(tab.key)
                }
              }}
              novelPath={tab.novelPath!}
              chapterFilePath={tab.chapterFilePath!}
              chapterData={tab.chapterData!}
              onChapterSelect={(chapter) => selectChapter(chapter, tab.novelPath!, tab.chapterFilePath!)}
              onChapterDataChange={async (data) => {
                // 先更新 Tab 内存数据，保证界面即时响应
                setTabs(prev => prev.map(t =>
                  t.key === tab.key ? { ...t, chapterData: data } : t
                ))
                // 再持久化到小说文件夹下的 .chapter 索引文件（按文件串行写入）
                try {
                  await runChapterFileTask(
                    tab.chapterFilePath!,
                    () => handleSaveFile(tab.chapterFilePath!, JSON.stringify(data, null, 2))
                  )
                } catch (error) {
                  message.error('保存章节索引失败')
                  console.error(error)
                }
              }}
              onSaveChapter={saveChapter}
              loadedContents={loadedContents}
              // 同步当前 Tab 的未保存状态，供关闭前提示
              onDirtyChange={(dirty) => {
                setTabs(prev => prev.map(t =>
                  t.key === tab.key ? { ...t, dirty } : t
                ))
              }}
              onOpenSettings={() => {
                setNovelSettingsPath(tab.chapterFilePath!)
                setShowNovelSettings(true)
              }}
            />
          </div>
        )

      case 'role': {
        const currentRole = tab.roleData?.roles.find(r => r.id === tab.roleData?.currentRoleId)
        return (
          <div className='h-full'>
            <RoleEditor
              role={currentRole || {
                id: '',
                code: '',
                name: '未选择',
                gender: '',
                birthday: '',
                avatar: '',
                attributes: [],
                images: [],
                timeline: []
              }}
              roleFile={tab.roleData!}
              rolePath={tab.rolePath || ''}
              onSave={saveRole}
              onUpdateRoleFile={(data) => updateRoleFile(tab.roleFilePath!, data)}
              onSelectRole={(selectedRole) => selectRole(selectedRole, tab.roleFilePath!, tab.roleData!)}
              onOpenSettings={() => {
                setRoleSettingsPath(tab.roleFilePath!)
                setShowRoleSettings(true)
              }}
              onAddRole={() => {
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
                  updateRoleFile(tab.roleFilePath!, updatedData)
                }
              }}
            />
          </div>
        )
      }

      case 'lore':
        return (
          <div className='h-full overflow-hidden'>
            <LoreLibrary request={loreOpenRequest} />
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
            onUpdate={(filename, key) => {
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
  const getTabIcon = (type: TabType): JSX.Element => {
    switch (type) {
      case 'novel': return <BookOutlined />
      case 'chapter': return <BookOutlined className='text-cyan-500' />
      case 'role': return <TeamOutlined />
      case 'lore': return <TagsOutlined />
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
            style={{ height: '100%' }}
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
            const success = await window.api.updateChapterFile(
              novelSettingsPath,
              JSON.stringify(data, null, 2)
            )
            if (success) {
              // 同步内存中的 Tab：标题跟随新名称，章节索引保持最新
              setTabs(prev => prev.map(t =>
                t.chapterFilePath === novelSettingsPath
                  ? { ...t, title: data.name, chapterData: data }
                  : t
              ))
            }
            return success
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
        onSave={(data) => updateRoleFile(roleSettingsPath, data)}
      />

      {/* 关窗/退出前的未保存确认：条件渲染，取消时可立即卸载，避免关闭动画在隐藏窗口下卡住 */}
      {closeRequestTabs !== null && (
        <Modal
          open
          title='有未保存的修改'
          closable={!closeSaving}
          maskClosable={false}
          keyboard={!closeSaving}
          footer={[
            <Button key='cancel' onClick={handleCancelClose} disabled={closeSaving}>
              取消
            </Button>,
            <Button
              key='discard'
              danger
              disabled={closeSaving}
              onClick={() => void window.api.confirmClose()}
            >
              {closeIsQuit ? '直接退出' : '直接关闭'}
            </Button>,
            <Button key='save' type='primary' loading={closeSaving} onClick={handleSaveAndClose}>
              {closeIsQuit ? '保存并退出' : '保存并关闭'}
            </Button>
          ]}
        >
          <div>以下标签页有未保存的修改：</div>
          <ul className='mt-2 pl-5 list-disc'>
            {closeRequestTabs.map((item) => (
              <li key={item.key}>{item.title}</li>
            ))}
          </ul>
        </Modal>
      )}

      {/* 导出格式选择：快捷键 Ctrl/Cmd + Shift + E 打开 */}
      {exportPickerOpen && (
        <Modal
          open
          title='导出小说'
          footer={null}
          onCancel={() => setExportPickerOpen(false)}
        >
          <div className='flex flex-col gap-2'>
            <Button
              onClick={() => {
                setExportPickerOpen(false)
                exportActiveNovel('md')
              }}
            >
              导出为 Markdown（.md）
            </Button>
            <Button
              onClick={() => {
                setExportPickerOpen(false)
                exportActiveNovel('txt')
              }}
            >
              导出为 TXT（.txt）
            </Button>
            <Button
              onClick={() => {
                setExportPickerOpen(false)
                exportActiveNovel('docx')
              }}
            >
              导出为 DOCX（.docx）
            </Button>
          </div>
          <div className='mt-3 text-xs text-gray-400'>
            导出整本小说，导出前会自动保存当前章节。
          </div>
        </Modal>
      )}

      {/* 重新加载确认：存在未保存修改时避免直接刷新丢内容 */}
      {reloadConfirmOpen && (
        <Modal
          open
          title='有未保存的修改'
          maskClosable={false}
          onCancel={() => setReloadConfirmOpen(false)}
          footer={[
            <Button key='cancel' onClick={() => setReloadConfirmOpen(false)}>
              取消
            </Button>,
            <Button
              key='reload'
              type='primary'
              danger
              onClick={() => {
                setReloadConfirmOpen(false)
                void window.api.windowCommand('reload')
              }}
            >
              重新加载
            </Button>
          ]}
        >
          <div>重新加载会丢失未保存的修改，确定继续吗？</div>
        </Modal>
      )}
    </div>
  )
}
