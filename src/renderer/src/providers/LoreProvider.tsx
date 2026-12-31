import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { message } from '../components/notifications'
import {
  createDefaultLoreFile,
  normalizeLoreFile,
  type LoreFile
} from '../../../utils/lore'

/** 设定库上下文：工作区共享的设定数据与保存状态 */
interface LoreContextValue {
  /** 当前设定库数据 */
  lore: LoreFile
  /** 当前工作区根路径：用于解析头像等相对路径 */
  workspacePath: string
  /** 是否正在从磁盘加载 */
  loading: boolean
  /** 是否正在写盘 */
  saving: boolean
  /** 最近一次成功保存的时间 */
  lastSavedAt: number | null
  /** 是否存在尚未写入磁盘的修改 */
  pending: boolean
  /** 以不可变方式更新设定库，并自动防抖保存 */
  updateLore: (updater: (prev: LoreFile) => LoreFile) => void
  /** 立即把待保存内容写入磁盘 */
  flushSave: () => Promise<boolean>
  /** 重新从磁盘读取 */
  reload: () => Promise<void>
}

const LoreContext = createContext<LoreContextValue | null>(null)

interface LoreProviderProps {
  workspacePath: string
  children: ReactNode
}

export const LoreProvider = ({ workspacePath, children }: LoreProviderProps): ReactNode => {
  // 设定库数据与引用：引用用于防抖回调、即时保存时读取最新值
  const [lore, setLore] = useState<LoreFile>(() => createDefaultLoreFile())
  const loreRef = useRef<LoreFile>(lore)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  // 是否有尚未落盘的修改（供关窗保护判断）
  const [pending, setPending] = useState(false)

  // 当前工作区路径、是否存在未落盘修改、防抖定时器
  const workspaceRef = useRef(workspacePath)
  const dirtyRef = useRef(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 写盘串行队列，避免连续保存时旧数据覆盖新数据
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  // 加载序号：工作区快速切换时忽略过期的读取结果
  const loadSeqRef = useRef(0)

  /** 把数据写入指定工作区的 .lore 文件（主进程内部使用临时文件原子替换） */
  const persist = useCallback(async (targetPath: string, data: LoreFile): Promise<boolean> => {
    setSaving(true)
    const task = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        await window.api.saveLore(targetPath, data)
      })
    saveQueueRef.current = task.catch(() => {})

    try {
      await task
      // 只有当前数据仍是这次保存的快照时才清除脏标记
      if (loreRef.current === data) {
        dirtyRef.current = false
        setPending(false)
      }
      setLastSavedAt(Date.now())
      return true
    } catch (error) {
      message.error('保存设定库失败')
      console.error(error)
      return false
    } finally {
      setSaving(false)
    }
  }, [])

  /** 从磁盘加载指定工作区的设定库；文件不存在时使用空设定库 */
  const loadFromDisk = useCallback(async (targetPath: string): Promise<void> => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    try {
      const raw = await window.api.readLore(targetPath)
      if (seq !== loadSeqRef.current) return
      const next = raw ? normalizeLoreFile(raw) : createDefaultLoreFile()
      loreRef.current = next
      dirtyRef.current = false
      setLore(next)
      setPending(false)
      setLastSavedAt(null)
    } catch (error) {
      if (seq !== loadSeqRef.current) return
      message.error('读取设定库失败')
      console.error(error)
      const fallback = createDefaultLoreFile()
      loreRef.current = fallback
      setLore(fallback)
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false)
      }
    }
  }, [])

  // 工作区变化时重新加载；离开时把未保存修改立即落盘
  useEffect(() => {
    workspaceRef.current = workspacePath
    void loadFromDisk(workspacePath)

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      if (dirtyRef.current) {
        void persist(workspacePath, loreRef.current)
      }
    }
  }, [workspacePath, loadFromDisk, persist])

  /** 更新设定库：立即反映到界面，并在 500ms 无操作后自动保存 */
  const updateLore = useCallback(
    (updater: (prev: LoreFile) => LoreFile): void => {
      const next = updater(loreRef.current)
      if (next === loreRef.current) return

      loreRef.current = next
      setLore(next)
      dirtyRef.current = true
      setPending(true)

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
      }
      const targetPath = workspaceRef.current
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null
        void persist(targetPath, loreRef.current)
      }, 500)
    },
    [persist]
  )

  /** 立即保存所有待写入内容 */
  const flushSave = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (!dirtyRef.current) return true
    return persist(workspaceRef.current, loreRef.current)
  }, [persist])

  const reload = useCallback(async (): Promise<void> => {
    await loadFromDisk(workspaceRef.current)
  }, [loadFromDisk])

  return (
    <LoreContext.Provider
      value={{ lore, workspacePath, loading, saving, lastSavedAt, pending, updateLore, flushSave, reload }}
    >
      {children}
    </LoreContext.Provider>
  )
}

/** 读取设定库上下文，必须在 LoreProvider 内使用 */
export function useLore(): LoreContextValue {
  const context = useContext(LoreContext)
  if (!context) {
    throw new Error('useLore 必须在 LoreProvider 内使用')
  }
  return context
}
