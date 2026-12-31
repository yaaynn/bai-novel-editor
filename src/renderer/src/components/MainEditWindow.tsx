import { JSX, useEffect, useState, useCallback, useRef } from 'react'
import { message } from './notifications'
import { ModalDialog } from './ModalDialog'
import type { FileTreeDataNode } from '../../../utils/file-tree'
import { Editor } from './Editor'
import { NovelEditorWithSidebar, NovelSidebarHandle } from './NovelEditorWithSidebar'
import { setActiveEditorAccess } from '../editor/active-editor'
import { LoreLibrary, type LoreOpenRequest } from './LoreLibrary'
import { RelationsView } from './relations/RelationsView'
import { NovelSettings } from './NovelSettings'
import { RoleEditor } from './RoleEditor'
import { RoleSettings } from './RoleSettings'
import { useCore } from '../providers/CoreProvider'
import { useLore } from '../providers/LoreProvider'
import {
  createWorkspaceTabsSession,
  readWorkspaceTabsSession,
  writeWorkspaceTabsSession,
  type PersistedWorkspaceTab
} from '../utils/workspaceTabs'
import { ChapterInfo, ChapterFile, getFlatChapterList, findChapterIndexById } from '../types/novel'
import { Role, RoleFile, createDefaultRoleFile } from '../types/role'
import type { ExportFormat } from '../../../utils/novel-export'
import {
  ApartmentOutlined,
  BookOutlined,
  TeamOutlined,
  FileTextOutlined,
  TagsOutlined,
  MenuUnfoldOutlined
} from './icons'

// Tab 类型
export type TabType = 'novel' | 'role' | 'chapter' | 'file' | 'lore' | 'relations'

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
  /** 关系图 Tab：打开时所在章节与重复打开请求序号 */
  relationsChapterId?: string
  relationsNonce?: number
  /** Tab 内是否存在未保存的修改（关闭前用于提示） */
  dirty?: boolean
}

/** 补齐角色库缺失字段：打开与恢复标签共用，避免两处规则不一致 */
function normalizeRoleFileData(data: RoleFile, roleName: string): RoleFile {
  if (!data.name) data.name = roleName
  if (!data.description) data.description = ''
  if (!data.attributes) {
    data.attributes = ['身高:cm', '体重:kg', '血型:', '星座:', '民族:', '籍贯:', '职业:', '爱好:']
  }
  if (!data.roles) data.roles = []
  if (!data.currentRoleId) data.currentRoleId = undefined
  return data
}

/** 兼容旧小说只保留扁平 chapters 的数据，保证设置保存后侧栏仍可访问 volumes。 */
function normalizeChapterFileData(data: ChapterFile): ChapterFile {
  return {
    ...data,
    volumes: Array.isArray(data.volumes) ? data.volumes : []
  }
}

export interface MainEditWindowProps {
  explorerVisible: boolean
  onShowExplorer: () => void
}

export const MainEditWindow = ({
  explorerVisible,
  onShowExplorer
}: MainEditWindowProps): JSX.Element => {
  const { core } = useCore()
  // 设定库的待保存状态与当前工作区路径
  const { pending: lorePending, flushSave: flushLoreSave, workspacePath } = useLore()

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

  // 标签会话是否已完成恢复；完成前禁止写入，避免空标签列表覆盖上次会话
  const [tabsHydrated, setTabsHydrated] = useState(false)
  // 已完成恢复的工作区路径：StrictMode 重复执行 effect 时避免重复恢复
  const restoringWorkspaceRef = useRef<string | null>(null)
  // 上次写入的会话内容：标签状态变化但序列化结果相同时跳过写盘
  const persistedSessionRef = useRef('')
  // 最新标签列表引用：异步恢复完成时判断用户是否已手动打开标签
  const tabsRef = useRef<EditTab[]>([])
  useEffect(() => {
    tabsRef.current = tabs
  }, [tabs])

  // 关窗保护：待处理的未保存标签页（非 null 时显示确认弹窗）
  const [closeRequestTabs, setCloseRequestTabs] = useState<{ key: string; title: string }[] | null>(
    null
  )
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
  const runChapterFileTask = useCallback(
    <T,>(chapterFilePath: string, task: () => Promise<T>): Promise<T> => {
      const previous = chapterFileQueueRef.current.get(chapterFilePath) ?? Promise.resolve()
      const result = previous.catch(() => {}).then(task)
      // 队列只关心“任务是否结束”，其成功与否由调用方自行处理
      chapterFileQueueRef.current.set(
        chapterFilePath,
        result.then(
          () => {},
          () => {}
        )
      )
      return result
    },
    []
  )

  // region 文件操作
  const handleReadFile = useCallback(async (filePath: string): Promise<string> => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    return await window.api.readFile(filePath)
  }, [])

  const handleSaveFile = useCallback(
    async (filePath: string, fileContent: string): Promise<void> => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      await window.api.saveFile(filePath, fileContent)
    },
    []
  )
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

  const loadChapterContent = useCallback(
    async (novelPath: string, chapterInfo: ChapterInfo): Promise<string | null> => {
      try {
        const filePath = `${novelPath}/${chapterInfo.file}`
        const content = await handleReadFile(filePath)
        return content
      } catch (error) {
        console.error('加载章节内容失败:', error)
        return null
      }
    },
    []
  )

  const updateSlidingWindow = useCallback(
    async (novelPath: string, chapterList: ChapterInfo[], currentIndex: number) => {
      const neededIndices = calculateWindowRange(chapterList.length, currentIndex)
      const neededIds = new Set(
        neededIndices.map((i) => chapterList[i]?.id).filter(Boolean) as string[]
      )
      // 只清理“当前小说”中已滑出窗口的章节，避免误删其他小说的缓存导致编辑器重新读盘
      const novelChapterIds = new Set(chapterList.map((c) => c.id))

      setLoadedContents((prev) => {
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
            setLoadedContents((prev) => {
              const newMap = new Map(prev)
              newMap.set(chapterInfo.id, content)
              return newMap
            })
          }
        }
      }
    },
    [loadChapterContent]
  )
  // endregion

  // region 小说操作
  const saveCurrentChapterId = useCallback(
    async (chapterFilePath: string, chapterId: string) => {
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
        setTabs((prev) =>
          prev.map((t) =>
            t.chapterFilePath === chapterFilePath && t.chapterData
              ? { ...t, chapterData: { ...t.chapterData, currentChapterId: chapterId } }
              : t
          )
        )
      } catch (error) {
        console.error('保存当前章节失败:', error)
      }
    },
    [runChapterFileTask]
  )

  /**
   * 读取小说标签所需的章节索引，并预加载当前章节附近的正文。
   * 手动打开与重启恢复共用，避免两套读取逻辑。
   */
  const loadNovelTab = useCallback(
    async (
      folderPath: string
    ): Promise<{
      tab: EditTab
      contents: Map<string, string>
      currentChapterId?: string
    } | null> => {
      // 检查是否为章节文件夹
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const result = await window.api.checkChapterFolder(folderPath)
      if (!result.isChapterFolder || !result.chapterFilePath) return null

      // 读取 .chapter 文件
      const content = await handleReadFile(result.chapterFilePath)
      const data: ChapterFile = JSON.parse(content)
      if (!data.volumes) data.volumes = []

      // 确定要打开的章节：优先使用索引中记录的当前章节
      let targetIndex = 0
      if (data.currentChapterId) {
        const found = findChapterIndexById(data, data.currentChapterId)
        if (found) targetIndex = found.index
      }
      const allChapters = getFlatChapterList(data)
      const targetChapter = allChapters[targetIndex]

      // 预加载当前章节前后两章，编辑器切换章节时无需重新读盘
      const contents = new Map<string, string>()
      if (targetChapter) {
        const neededIndices = calculateWindowRange(allChapters.length, targetIndex)
        for (const idx of neededIndices) {
          const chapterInfo = allChapters[idx]
          if (!chapterInfo) continue
          const chapterContent = await loadChapterContent(folderPath, chapterInfo)
          if (chapterContent !== null) contents.set(chapterInfo.id, chapterContent)
        }
      }

      // 小说 Tab：章节列表与切换统一由侧栏承担，不再为每个章节单独创建 Tab
      return {
        tab: {
          key: `novel-${folderPath}`,
          type: 'novel',
          title: data.name,
          novelPath: folderPath,
          chapterFilePath: result.chapterFilePath,
          chapterData: data
        },
        contents,
        currentChapterId: targetChapter?.id
      }
    },
    [handleReadFile, loadChapterContent]
  )

  const openNovel = useCallback(
    async (folderPath: string): Promise<void> => {
      try {
        // 检查是否已打开
        const existingTab = tabs.find((t) => t.type === 'novel' && t.novelPath === folderPath)
        if (existingTab) {
          setActiveTabKey(existingTab.key)
          return
        }

        const loaded = await loadNovelTab(folderPath)
        if (!loaded) {
          message.error('该文件夹不是小说文件夹')
          return
        }

        setTabs((prev) => [...prev, loaded.tab])
        setActiveTabKey(loaded.tab.key)

        // 合并到缓存（不清空其他小说已加载的章节）
        if (loaded.contents.size > 0) {
          loadedContentsRef.current = new Map([...loadedContentsRef.current, ...loaded.contents])
          setLoadedContents((prev) => new Map([...prev, ...loaded.contents]))
        }

        // 保存当前章节
        if (loaded.currentChapterId && loaded.tab.chapterFilePath) {
          saveCurrentChapterId(loaded.tab.chapterFilePath, loaded.currentChapterId)
        }
      } catch (error) {
        message.error('打开小说失败')
        console.error(error)
      }
    },
    [tabs, loadNovelTab, saveCurrentChapterId]
  )

  /**
   * 打开某本小说的关系图 Tab。
   * 每本小说保持一个单例 Tab；重复打开时更新章节参数并递增 nonce，触发版本定位。
   */
  const openRelations = useCallback(
    (
      novelPath: string,
      chapterFilePath: string,
      chapterId: string | null,
      novelName: string
    ): void => {
      const key = `relations-${novelPath}`
      const nonce = Date.now()

      setTabs((prev) => {
        const existing = prev.find((tab) => tab.key === key)
        if (existing) {
          return prev.map((tab) =>
            tab.key === key
              ? {
                  ...tab,
                  type: 'relations' as const,
                  title: `关系图 · ${novelName}`,
                  chapterFilePath,
                  relationsChapterId: chapterId ?? undefined,
                  relationsNonce: nonce
                }
              : tab
          )
        }
        return [
          ...prev,
          {
            key,
            type: 'relations' as const,
            title: `关系图 · ${novelName}`,
            novelPath,
            chapterFilePath,
            relationsChapterId: chapterId ?? undefined,
            relationsNonce: nonce
          }
        ]
      })
      setActiveTabKey(key)
    },
    []
  )

  const selectChapter = useCallback(
    (chapterInfo: ChapterInfo, novelPath: string, chapterFilePath: string) => {
      // 章节在小说 Tab 的侧栏内切换，这里只维护滑动窗口和“当前章节”记录
      // 注意：按 novelPath 定位对应小说 Tab 的数据，避免多本小说同时打开时相互串数据
      const novelTab = tabs.find((t) => t.type === 'novel' && t.novelPath === novelPath)
      if (novelTab?.chapterData) {
        const allChapters = getFlatChapterList(novelTab.chapterData)
        const currentIndex = allChapters.findIndex((c) => c.id === chapterInfo.id)
        if (currentIndex >= 0) {
          updateSlidingWindow(novelPath, allChapters, currentIndex)
        }
      }

      // 保存当前章节
      saveCurrentChapterId(chapterFilePath, chapterInfo.id)
    },
    [tabs, updateSlidingWindow, saveCurrentChapterId]
  )

  const saveChapter = useCallback(
    async (chapterId: string, content: string): Promise<boolean> => {
      try {
        // 章节归属小说 Tab：在已打开小说的章节索引中定位源文件
        for (const tab of tabs) {
          if (tab.type !== 'novel' || !tab.novelPath || !tab.chapterData) continue

          const chapterInfo = getFlatChapterList(tab.chapterData).find((c) => c.id === chapterId)
          if (!chapterInfo) continue

          await handleSaveFile(`${tab.novelPath}/${chapterInfo.file}`, content)

          // 更新本地缓存
          setLoadedContents((prev) => {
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
    },
    [tabs]
  )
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
    const existingTab = tabs.find((t) => t.type === 'role' && t.roleFilePath === actualFilePath)
    if (existingTab) {
      setActiveTabKey(existingTab.key)
      return
    }

    setTabs((prev) => [...prev, roleTab])
    setActiveTabKey(roleTab.key)
  }

  const openRole = useCallback(
    async (roleFilePath: string): Promise<void> => {
      try {
        // 检查是否已打开
        const existingTab = tabs.find((t) => t.type === 'role' && t.roleFilePath === roleFilePath)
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
          if (window.confirm(`角色文件「${fileName}」为空。\n是否初始化为新的角色文件？`)) {
            const newRoleFile = createDefaultRoleFile(roleName)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await window.api.saveFile(actualFilePath, JSON.stringify(newRoleFile, null, 2))
            finishOpenRole(newRoleFile, actualFilePath, roleName)
          }
          return
        }

        try {
          data = JSON.parse(trimmedContent)
        } catch {
          const warning = `角色文件「${fileName}」的 JSON 格式无效，无法解析。\n\n建议：使用文本编辑器修复 JSON 语法。\n\n警告：选择“确定”重新初始化将覆盖原文件内容。`
          if (window.confirm(warning)) {
            const newRoleFile = createDefaultRoleFile(roleName)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            await window.api.saveFile(actualFilePath, JSON.stringify(newRoleFile, null, 2))
            finishOpenRole(newRoleFile, actualFilePath, roleName)
          }
          return
        }

        // 确保必要字段存在
        data = normalizeRoleFileData(data, roleName)

        finishOpenRole(data, actualFilePath, roleName)
      } catch (error) {
        message.error('打开角色文件失败')
        console.error(error)
      }
    },
    [tabs]
  )

  const selectRole = useCallback(
    (role: Role, roleFilePath: string, roleData: RoleFile) => {
      const tabKey = `role-${roleFilePath}`
      const tab = tabs.find((t) => t.key === tabKey)
      if (tab) {
        // 更新当前选中的角色
        const updatedData = { ...roleData, currentRoleId: role.id }
        setTabs((prev) =>
          prev.map((t) => (t.key === tabKey ? { ...t, roleData: updatedData, role } : t))
        )
      }
    },
    [tabs]
  )

  const saveRole = useCallback(
    async (role: Role): Promise<boolean> => {
      // 通过“哪个 Tab 的角色库包含该角色”定位角色文件，避免写错目标文件
      const roleTab = tabs.find(
        (t) => t.type === 'role' && t.roleData?.roles.some((r) => r.id === role.id)
      )
      // 直接使用该 Tab 自身的数据，避免多标签时用到别的角色库
      if (!roleTab || !roleTab.roleData) return false

      try {
        const updatedData = {
          ...roleTab.roleData,
          roles: roleTab.roleData.roles.map((r) => (r.id === role.id ? role : r))
        }

        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const success = await window.api.updateChapterFile(
          roleTab.roleFilePath!,
          JSON.stringify(updatedData, null, 2)
        )

        if (success) {
          setTabs((prev) =>
            prev.map((t) => (t.key === roleTab.key ? { ...t, roleData: updatedData } : t))
          )
        }
        return success
      } catch (error) {
        console.error('保存角色失败:', error)
        return false
      }
    },
    [tabs]
  )

  /** 保存角色库设置：按传入的角色文件路径精确写回，避免多标签写错文件 */
  const updateRoleFile = useCallback(
    async (roleFilePath: string, updatedData: RoleFile): Promise<boolean> => {
      const roleTab = tabs.find((t) => t.type === 'role' && t.roleFilePath === roleFilePath)
      if (!roleTab) return false

      try {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const success = await window.api.updateChapterFile(
          roleFilePath,
          JSON.stringify(updatedData, null, 2)
        )

        if (success) {
          setTabs((prev) =>
            prev.map((t) => (t.key === roleTab.key ? { ...t, roleData: updatedData } : t))
          )
        }
        return success
      } catch (error) {
        console.error('保存角色设置失败:', error)
        return false
      }
    },
    [tabs]
  )
  // endregion

  // region 文件操作
  const openFile = useCallback(
    (fileNode: FileTreeDataNode) => {
      const filename = typeof fileNode.title === 'string' ? fileNode.title : ''
      const filepath = typeof fileNode.key === 'string' ? fileNode.key : ''

      // 检查是否已打开
      const existingTab = tabs.find((t) => t.filePath === filepath)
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

        setTabs((prev) => [...prev, newTab])
        setActiveTabKey(newTab.key)
      }
    },
    [tabs]
  )
  // endregion

  // region 标签会话恢复
  /**
   * 按持久化描述重建标签。
   * 文件不存在、内容损坏或类型不支持时返回 null，由恢复流程跳过。
   */
  const restoreTab = useCallback(
    async (
      descriptor: PersistedWorkspaceTab
    ): Promise<{ tab: EditTab; contents?: Map<string, string> } | null> => {
      try {
        switch (descriptor.type) {
          case 'novel': {
            const loaded = await loadNovelTab(descriptor.novelPath)
            return loaded ? { tab: loaded.tab, contents: loaded.contents } : null
          }
          case 'role': {
            const content = await handleReadFile(descriptor.roleFilePath)
            const trimmed = content.trim()
            if (!trimmed) return null

            const fileName = descriptor.roleFilePath.split('/').pop() || '角色库'
            const roleName = fileName.replace(/\.role$/, '')
            const data = normalizeRoleFileData(JSON.parse(trimmed) as RoleFile, roleName)
            return {
              tab: {
                key: `role-${descriptor.roleFilePath}`,
                type: 'role',
                title: roleName,
                rolePath: descriptor.roleFilePath.replace(/\.role$/, ''),
                roleFilePath: descriptor.roleFilePath,
                roleData: data
              }
            }
          }
          case 'file': {
            // 只恢复 Markdown 文件，并确认文件仍然可读取
            if (!descriptor.filePath.endsWith('.md')) return null
            await handleReadFile(descriptor.filePath)
            return {
              tab: {
                key: `file-${descriptor.filePath}`,
                type: 'file',
                title: descriptor.filePath.split('/').pop() || '未命名文件',
                filePath: descriptor.filePath
              }
            }
          }
          case 'lore':
            return { tab: { key: 'lore-library', type: 'lore', title: '设定库' } }
          case 'relations': {
            // 关系图依赖章节索引文件，文件失效时跳过
            await handleReadFile(descriptor.chapterFilePath)
            return {
              tab: {
                key: `relations-${descriptor.novelPath}`,
                type: 'relations',
                title: descriptor.title,
                novelPath: descriptor.novelPath,
                chapterFilePath: descriptor.chapterFilePath,
                relationsChapterId: descriptor.chapterId,
                relationsNonce: Date.now()
              }
            }
          }
          default:
            return null
        }
      } catch (error) {
        // 单个标签恢复失败不影响其他标签
        console.warn('恢复标签失败，已跳过:', descriptor, error)
        return null
      }
    },
    [handleReadFile, loadNovelTab]
  )

  // 首次进入工作区时恢复上次打开的标签；恢复完成后才允许保存新会话
  useEffect(() => {
    if (!workspacePath) return
    // StrictMode 会重复执行 effect；同一工作区只恢复一次
    if (restoringWorkspaceRef.current === workspacePath) return
    restoringWorkspaceRef.current = workspacePath
    setTabsHydrated(false)

    const session = readWorkspaceTabsSession(workspacePath)
    if (!session || session.tabs.length === 0) {
      setTabsHydrated(true)
      return
    }

    void (async () => {
      const restoredTabs: EditTab[] = []
      const contents = new Map<string, string>()
      let skipped = 0

      for (const descriptor of session.tabs) {
        const result = await restoreTab(descriptor)
        if (!result) {
          skipped += 1
          continue
        }
        restoredTabs.push(result.tab)
        if (result.contents) {
          for (const [chapterId, text] of result.contents) contents.set(chapterId, text)
        }
      }

      // 合并预加载章节；不清空其他已打开小说的缓存
      if (contents.size > 0) {
        loadedContentsRef.current = new Map([...loadedContentsRef.current, ...contents])
        setLoadedContents((prev) => new Map([...prev, ...contents]))
      }

      // 用户可能在恢复期间手动打开标签：保留现有标签，只追加缺失项
      setTabs((prev) => {
        if (prev.length === 0) return restoredTabs
        const existingKeys = new Set(prev.map((tab) => tab.key))
        const appended = restoredTabs.filter((tab) => !existingKeys.has(tab.key))
        return appended.length > 0 ? [...prev, ...appended] : prev
      })

      // 用户已经手动打开标签时不抢焦点，否则恢复上次激活项
      if (tabsRef.current.length === 0 && restoredTabs.length > 0) {
        const preferredKey =
          session.activeKey && restoredTabs.some((tab) => tab.key === session.activeKey)
            ? session.activeKey
            : restoredTabs[restoredTabs.length - 1].key
        setActiveTabKey(preferredKey)
      }

      setTabsHydrated(true)
      if (skipped > 0) {
        message.info(`已跳过 ${skipped} 个无法恢复的标签页`)
      }
    })()
  }, [workspacePath, restoreTab])

  // 标签打开、关闭或切换后保存会话；相同内容不重复写盘
  useEffect(() => {
    if (!workspacePath || !tabsHydrated) return
    const session = createWorkspaceTabsSession(tabs, activeTabKey)
    const serialized = JSON.stringify(session)
    if (serialized === persistedSessionRef.current) return
    persistedSessionRef.current = serialized
    writeWorkspaceTabsSession(workspacePath, session)
  }, [tabs, activeTabKey, workspacePath, tabsHydrated])
  // endregion

  // region Tab 关闭
  /** 真正移除 Tab，并处理激活项切换 */
  const removeTab = useCallback(
    (targetKey: string) => {
      const newTabs = tabs.filter((t) => t.key !== targetKey)
      setTabs(newTabs)
      if (activeTabKey === targetKey) {
        setActiveTabKey(newTabs.length > 0 ? newTabs[newTabs.length - 1].key : undefined)
      }
    },
    [tabs, activeTabKey]
  )

  /** 关闭 Tab：存在未保存修改时先确认 */
  const closeTab = useCallback(
    (targetKey: string) => {
      const tab = tabs.find((t) => t.key === targetKey)
      if (!tab) return

      // 有未保存修改时提示，避免直接丢弃内容
      if (tab.dirty) {
        if (window.confirm(`关闭「${tab.title}」后，未保存的修改将丢失。仍然关闭吗？`)) {
          removeTab(targetKey)
        }
        return
      }

      removeTab(targetKey)
    },
    [tabs, removeTab]
  )

  /** 打开导出格式选择弹窗：快捷键与原生菜单共用 */
  const openExportPicker = useCallback((): void => {
    // 仅在当前标签页为小说时允许导出
    const tab = tabs.find((t) => t.key === activeTabKey)
    if (!tab || tab.type !== 'novel') {
      message.info('请先打开要导出的小说')
      return
    }
    setExportPickerOpen(true)
  }, [tabs, activeTabKey])

  /** 导出当前激活的小说标签页：顶部菜单与快捷键共用 */
  const exportActiveNovel = useCallback(
    (format: ExportFormat): void => {
      if (!activeTabKey) {
        message.info('请先打开要导出的小说')
        return
      }
      const tab = tabs.find((t) => t.key === activeTabKey)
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
    },
    [activeTabKey, tabs]
  )

  // 注册当前激活小说章节的能力：插入文本、读取正文；章节切换时重新注册并通知工具
  useEffect(() => {
    /** 取当前激活的小说章节句柄；非小说标签返回 null */
    const getActiveHandle = (): NovelSidebarHandle | null => {
      if (!activeTabKey) return null
      const tab = tabs.find((item) => item.key === activeTabKey)
      if (!tab || tab.type !== 'novel') return null
      return novelSidebarHandles.current.get(activeTabKey) ?? null
    }

    setActiveEditorAccess({
      insertText: (text: string): boolean => getActiveHandle()?.insertText(text) ?? false,
      getContent: (): string | null => getActiveHandle()?.getContent() ?? null
    })

    // 组件卸载时清空，避免工具继续向已销毁的编辑器发送
    return () => setActiveEditorAccess(null)
  }, [activeTabKey, tabs])

  // 顶部菜单命令：保存当前章节 / 关闭当前标签页 / 导出当前小说
  useEffect(() => {
    const handleMenuSave = (): void => {
      if (!activeTabKey) return
      const tab = tabs.find((t) => t.key === activeTabKey)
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

    // 关闭工作区：确认未保存修改后清空所有标签页，并通知外层回到选择页
    const handleMenuCloseWorkspace = (): void => {
      const closeAll = (): void => {
        // 设定库的待保存内容先落盘，避免随工作区一起丢失
        void flushLoreSave()
        // 关闭工作区不覆盖上次标签会话，下次打开仍可恢复
        setTabsHydrated(false)
        setTabs([])
        setActiveTabKey(undefined)
        setLoadedContents(new Map())
        loadedContentsRef.current = new Map()
        core.bus.emit('workspace:close')
      }

      if (tabs.some((t) => t.dirty)) {
        if (window.confirm('关闭工作区后，所有未保存的修改将丢失。仍然关闭吗？')) closeAll()
        return
      }
      closeAll()
    }

    const handleMenuExport = (format: ExportFormat): void => {
      exportActiveNovel(format)
    }

    const handleMenuExportPicker = (): void => {
      openExportPicker()
    }

    const handleMenuReload = (): void => {
      // 有未保存修改时先确认，避免重新加载丢失内容
      if (tabs.some((t) => t.dirty)) {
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
    core.bus.on('menu:close-workspace', handleMenuCloseWorkspace)
    return (): void => {
      core.bus.off('menu:save', handleMenuSave)
      core.bus.off('menu:close-tab', handleMenuCloseTab)
      core.bus.off('menu:export', handleMenuExport)
      core.bus.off('menu:export-picker', handleMenuExportPicker)
      core.bus.off('menu:reload', handleMenuReload)
      core.bus.off('menu:close-workspace', handleMenuCloseWorkspace)
    }
  }, [activeTabKey, tabs, closeTab, core, exportActiveNovel, openExportPicker, flushLoreSave])

  // 资源管理器或外部入口保存小说设置后，同步已打开标签的内存数据
  useEffect(() => {
    const handleNovelSettingsSaved = ({
      chapterFilePath,
      data
    }: {
      chapterFilePath: string
      data: ChapterFile
    }): void => {
      const normalizePath = (path: string): string => {
        const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
        return /^[A-Za-z]:\//.test(normalized) ? normalized.toLowerCase() : normalized
      }
      const savedPath = normalizePath(chapterFilePath)
      const normalizedData = normalizeChapterFileData(data)
      setTabs((prev) =>
        prev.map((tab) =>
          tab.chapterFilePath && normalizePath(tab.chapterFilePath) === savedPath
            ? { ...tab, title: normalizedData.name, chapterData: normalizedData }
            : tab
        )
      )
    }

    core.bus.on('novel-settings:saved', handleNovelSettingsSaved)
    return () => core.bus.off('novel-settings:saved', handleNovelSettingsSaved)
  }, [core])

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
      const dirtyTabs = tabs.filter((t) => t.dirty)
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
      setCloseRequestTabs(dirtyTabs.map((t) => ({ key: t.key, title: t.title })))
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

  // 菜单「设定 → 关系图」：为当前小说（或首个已打开小说）打开关系图
  useEffect(() => {
    const handleOpenRelationsActive = (): void => {
      const current = tabs.find((tab) => tab.key === activeTabKey)
      const novelTab =
        current?.type === 'novel' ? current : tabs.find((tab) => tab.type === 'novel')
      if (!novelTab?.novelPath || !novelTab.chapterFilePath) {
        message.info('请先打开一本小说')
        return
      }
      openRelations(
        novelTab.novelPath,
        novelTab.chapterFilePath,
        novelTab.chapterData?.currentChapterId ?? null,
        novelTab.chapterData?.name ?? '小说'
      )
    }

    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    core.bus.on('relations:open-active', handleOpenRelationsActive)
    return () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      core.bus.off('relations:open-active', handleOpenRelationsActive)
    }
  }, [tabs, activeTabKey, openRelations])

  // 渲染 Tab 内容
  const renderTabContent = (tab: EditTab): JSX.Element => {
    switch (tab.type) {
      case 'novel':
        return (
          <div className="h-full">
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
              onChapterSelect={(chapter) =>
                selectChapter(chapter, tab.novelPath!, tab.chapterFilePath!)
              }
              onChapterDataChange={async (data) => {
                // 先更新 Tab 内存数据，保证界面即时响应
                setTabs((prev) =>
                  prev.map((t) => (t.key === tab.key ? { ...t, chapterData: data } : t))
                )
                // 再持久化到小说文件夹下的 .chapter 索引文件（按文件串行写入）
                try {
                  await runChapterFileTask(tab.chapterFilePath!, () =>
                    handleSaveFile(tab.chapterFilePath!, JSON.stringify(data, null, 2))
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
                setTabs((prev) => prev.map((t) => (t.key === tab.key ? { ...t, dirty } : t)))
              }}
              onOpenSettings={() => {
                setNovelSettingsPath(tab.chapterFilePath!)
                setShowNovelSettings(true)
              }}
              onOpenRelations={(chapterId) =>
                openRelations(
                  tab.novelPath!,
                  tab.chapterFilePath!,
                  chapterId,
                  tab.chapterData?.name ?? '小说'
                )
              }
            />
          </div>
        )

      case 'role': {
        const currentRole = tab.roleData?.roles.find((r) => r.id === tab.roleData?.currentRoleId)
        return (
          <div className="h-full">
            <RoleEditor
              role={
                currentRole || {
                  id: '',
                  code: '',
                  name: '未选择',
                  gender: '',
                  birthday: '',
                  avatar: '',
                  attributes: [],
                  images: [],
                  timeline: []
                }
              }
              roleFile={tab.roleData!}
              rolePath={tab.rolePath || ''}
              onSave={saveRole}
              onUpdateRoleFile={(data) => updateRoleFile(tab.roleFilePath!, data)}
              onSelectRole={(selectedRole) =>
                selectRole(selectedRole, tab.roleFilePath!, tab.roleData!)
              }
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
          <div className="h-full overflow-hidden">
            <LoreLibrary request={loreOpenRequest} />
          </div>
        )

      case 'relations':
        return (
          <div className="h-full overflow-hidden">
            <RelationsView
              novelPath={tab.novelPath!}
              chapterFilePath={tab.chapterFilePath!}
              novelName={tab.chapterData?.name ?? '小说'}
              initialChapterId={tab.relationsChapterId}
              requestNonce={tab.relationsNonce}
              active={activeTabKey === tab.key}
            />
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
              setTabs((prev) => prev.map((t) => (t.key === key ? { ...t, title: filename } : t)))
            }}
          />
        )

      default:
        return <div className="p-6 text-center text-base-content/50">未知内容</div>
    }
  }

  // 获取 Tab 图标
  const getTabIcon = (type: TabType): JSX.Element => {
    switch (type) {
      case 'novel':
        return <BookOutlined />
      case 'chapter':
        return <BookOutlined className="text-cyan-500" />
      case 'role':
        return <TeamOutlined />
      case 'lore':
        return <TagsOutlined />
      case 'relations':
        return <ApartmentOutlined />
      case 'file':
        return <FileTextOutlined />
      default:
        return <FileTextOutlined />
    }
  }

  return (
    <div
      data-testid="main-edit-window"
      className="h-full w-full min-w-0 overflow-hidden flex bg-base-200/25"
    >
      {/* 主编辑区 */}
      <div className="min-w-0 flex-1 flex flex-col">
        <div className="flex h-10 min-w-0 shrink-0 items-center border-b border-base-300 bg-base-200 px-2">
          {!explorerVisible && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-circle mr-1 shrink-0 text-base-content/60"
              title="展开资源管理器"
              aria-label="展开资源管理器"
              onClick={onShowExplorer}
            >
              <MenuUnfoldOutlined />
            </button>
          )}
          <div
            role="tablist"
            className="tabs tabs-bordered flex min-w-0 flex-1 flex-nowrap overflow-x-auto"
          >
            {tabs.map((tab) => (
              <div key={tab.key} className="flex shrink-0 items-center">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTabKey === tab.key}
                  className={`tab gap-2 inline-flex items-center whitespace-nowrap ${activeTabKey === tab.key ? 'tab-active' : ''}`}
                  onClick={() => setActiveTabKey(tab.key)}
                >
                  {getTabIcon(tab.type)}
                  <span className="min-w-0 truncate">{tab.title}</span>
                  {tab.dirty && (
                    <span className="text-warning" aria-label="未保存">
                      ●
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs btn-circle mr-1"
                  aria-label={`关闭${tab.title}`}
                  onClick={() => closeTab(tab.key)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
        {tabs.length > 0 ? (
          <div className="min-h-0 min-w-0 flex-1">
            {tabs.map((tab) => (
              <div
                key={tab.key}
                role="tabpanel"
                hidden={activeTabKey !== tab.key}
                className="h-full min-w-0"
              >
                {renderTabContent(tab)}
              </div>
            ))}
          </div>
        ) : (
          <div className="ne-empty-state min-h-0 min-w-0 flex-1 flex items-center justify-center">
            <div className="text-center">
              <div className="mb-1 font-semibold text-base-content/70">开始创作</div>
              <div className="text-sm text-base-content/45">从左侧资源管理器打开文件开始编辑</div>
            </div>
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
              const normalizedData = normalizeChapterFileData(data)
              // 同步内存中的 Tab：标题跟随新名称，章节索引保持最新
              setTabs((prev) =>
                prev.map((t) =>
                  t.chapterFilePath === novelSettingsPath
                    ? { ...t, title: normalizedData.name, chapterData: normalizedData }
                    : t
                )
              )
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
        <ModalDialog
          title="有未保存的修改"
          open
          onClose={() => {
            if (!closeSaving) void handleCancelClose()
          }}
          footer={
            <>
              <button
                type="button"
                className="btn"
                disabled={closeSaving}
                onClick={() => void handleCancelClose()}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-error"
                disabled={closeSaving}
                onClick={() => void window.api.confirmClose()}
              >
                {closeIsQuit ? '直接退出' : '直接关闭'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={closeSaving}
                onClick={() => void handleSaveAndClose()}
              >
                {closeSaving ? '保存中…' : closeIsQuit ? '保存并退出' : '保存并关闭'}
              </button>
            </>
          }
        >
          <div>以下标签页有未保存的修改：</div>
          <ul className="mt-2 pl-5 list-disc">
            {closeRequestTabs.map((item) => (
              <li key={item.key}>{item.title}</li>
            ))}
          </ul>
        </ModalDialog>
      )}

      {/* 导出格式选择：快捷键 Ctrl/Cmd + Shift + E 打开 */}
      {exportPickerOpen && (
        <ModalDialog title="导出小说" open onClose={() => setExportPickerOpen(false)}>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setExportPickerOpen(false)
                exportActiveNovel('md')
              }}
            >
              导出为 Markdown（.md）
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setExportPickerOpen(false)
                exportActiveNovel('txt')
              }}
            >
              导出为 TXT（.txt）
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setExportPickerOpen(false)
                exportActiveNovel('docx')
              }}
            >
              导出为 DOCX（.docx）
            </button>
          </div>
          <div className="mt-3 text-xs text-base-content/50">
            导出整本小说，导出前会自动保存当前章节。
          </div>
        </ModalDialog>
      )}

      {/* 重新加载确认：存在未保存修改时避免直接刷新丢内容 */}
      {reloadConfirmOpen && (
        <ModalDialog
          title="有未保存的修改"
          open
          onClose={() => setReloadConfirmOpen(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setReloadConfirmOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-error"
                onClick={() => {
                  setReloadConfirmOpen(false)
                  void window.api.windowCommand('reload')
                }}
              >
                重新加载
              </button>
            </>
          }
        >
          <div>重新加载会丢失未保存的修改，确定继续吗？</div>
        </ModalDialog>
      )}
    </div>
  )
}
