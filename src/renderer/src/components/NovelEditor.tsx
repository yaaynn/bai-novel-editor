import {
  JSX,
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle
} from 'react'
import { message } from './notifications'
import { ModalDialog } from './ModalDialog'
import {
  LoadingOutlined,
  SaveOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  TagsOutlined,
  RobotOutlined,
  EditOutlined,
  BoldOutlined,
  ItalicOutlined,
  StrikethroughOutlined,
  UnorderedListOutlined,
  OrderedListOutlined,
  LinkOutlined,
  UndoOutlined,
  RedoOutlined
} from './icons'
import { ChapterInfo, VolumeInfo } from '../types/novel'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'
import { loadPanelWidth, savePanelWidth } from '../utils/panel-width'
import { MIN_VISIBLE_PANE_WIDTH, clampPaneWidth } from '../utils/layout-width'
import { notifyActiveEditorChanged } from '../editor/active-editor'
import { useContainerWidth } from '../hooks/use-container-width'
import { LoreExtractModal } from './LoreExtractModal'
import { LoreQuickCreateModal } from './LoreQuickCreateModal'
import { LoreDetailModal } from './LoreDetailModal'
import { AIWritingPanel } from './AIWritingPanel'
import { QuickPlotPalette } from './QuickPlotPalette'
import { useCore } from '../providers/CoreProvider'
import { createEditorBridge } from '../editor/editor-bridge'
import {
  DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT,
  getAIHintPartialAcceptKey
} from '../editor/ai-inline-hint'
import {
  EDITOR_SETTINGS_MAX_PROMPT_LENGTH,
  type EditorSettings
} from '../../../utils/editor-settings'
import type { LoreAIProfile } from '../../../utils/lore-ai'
import { useLore } from '../providers/LoreProvider'
import { loadLegacyRoleEntities } from '../utils/legacyRoleLore'
import type { LoreEntity } from '../../../utils/lore'
import { CodeMirrorNovelEditor, type CodeMirrorNovelEditorHandle } from './CodeMirrorNovelEditor'
import { SymbolInputBar } from './SymbolInputBar'

/** 自动保存防抖时长（毫秒） */
const AUTO_SAVE_DELAY = 3000

/** AI 写作面板的默认、最小与最大宽度（像素） */
const AI_PANEL_DEFAULT_WIDTH = 360
const AI_PANEL_MIN_WIDTH = 300
const AI_PANEL_MAX_WIDTH = 640
/** 正文编辑器至少保留的宽度，窗口变窄时优先压缩 AI 面板 */
const EDITOR_MIN_WIDTH = 360

interface NovelEditorProps {
  novelPath: string
  chapterInfo: ChapterInfo
  /** 全书卷与章节：AI 写作面板引用章节时使用 */
  chapterVolumes: VolumeInfo[]
  /** 全书总大纲：AI 写作可将其作为背景资料 */
  overallOutline?: string
  initialContent?: string
  onSave: (content: string) => Promise<boolean>
  onContentChange: (content: string) => void
  /** 未保存状态变化时通知父组件（用于切换章节、关闭 Tab 前的保护） */
  onDirtyChange?: (dirty: boolean) => void
}

/** 暴露给父组件的命令式方法，供切换章节前查询/触发保存 */
export interface NovelEditorHandle {
  isDirty: () => boolean
  save: () => Promise<boolean>
  /** 在当前光标处插入文本；编辑器未就绪时返回 false */
  insertText: (text: string) => boolean
  /** 读取当前章节正文 */
  getContent: () => string
}

export const NovelEditor = forwardRef<NovelEditorHandle, NovelEditorProps>(
  (props, ref): JSX.Element => {
    // 设定库：名称高亮、悬停卡片与自动完成的数据来源
    const { lore, workspacePath } = useLore()
    const { core } = useCore()
    // CodeMirror 命令句柄：工具栏按钮通过它操作选区与行前缀
    const codeMirrorRef = useRef<CodeMirrorNovelEditorHandle>(null)
    // 编辑器桥接对象：AI 写作通过它读取选区与写回结果，与具体编辑器解耦
    const editorBridge = useMemo(() => createEditorBridge(), [])
    const [content, setContent] = useState('')
    const [isLoading, setIsLoading] = useState(true)
    const [isDirty, setIsDirty] = useState(false)
    const [isSaving, setIsSaving] = useState(false)

    // 章节内容变化后通知工具刷新分析；防抖避免每次输入都触发
    useEffect(() => {
      const timer = window.setTimeout(() => notifyActiveEditorChanged(), 500)
      return () => window.clearTimeout(timer)
    }, [content])
    // 设定浮层、AI 提取弹窗与 AI 写作面板
    const [loreMenuOpen, setLoreMenuOpen] = useState(false)
    const [extractModalOpen, setExtractModalOpen] = useState(false)
    // 悬停卡“查看详情”打开的设定条目
    const [loreDetailEntity, setLoreDetailEntity] = useState<LoreEntity | null>(null)
    // 从编辑器右键菜单创建资料：保存弹窗状态与选中文本
    const [loreCreateOpen, setLoreCreateOpen] = useState(false)
    const [loreCreateText, setLoreCreateText] = useState('')
    const [aiWritingOpen, setAiWritingOpen] = useState(false)
    // Cmd+I 快速写剧情浮层：幂等打开，重复触发不重复生成
    const [quickPlotOpen, setQuickPlotOpen] = useState(false)
    // 分栏容器宽度：用于窗口变窄时限制 AI 面板的最大宽度
    const [splitterRef, containerWidth] = useContainerWidth<HTMLDivElement>()
    const [aiPanelWidth, setAiPanelWidth] = useState(() =>
      loadPanelWidth(
        LocalStorageKeys.AI_WRITING_PANEL_WIDTH,
        AI_PANEL_DEFAULT_WIDTH,
        AI_PANEL_MIN_WIDTH,
        AI_PANEL_MAX_WIDTH
      )
    )
    // 按容器实际可用宽度钳制 AI 面板，极窄时隐藏面板优先保证正文可读
    const renderedAiPanelWidth = clampPaneWidth({
      desired: aiPanelWidth,
      containerWidth,
      minWidth: AI_PANEL_MIN_WIDTH,
      maxWidth: AI_PANEL_MAX_WIDTH,
      otherPaneMinWidth: EDITOR_MIN_WIDTH
    })
    const showAiPanel = aiWritingOpen && renderedAiPanelWidth >= MIN_VISIBLE_PANE_WIDTH
    const resizeStart = useRef<{ x: number; width: number } | null>(null)
    // 自动保存开关：默认开启，用户选择会持久化到 localStorage
    const [autoSave, setAutoSave] = useState<boolean>(
      () => localStorage.getItem(LocalStorageKeys.NOVEL_AUTO_SAVE) !== 'false'
    )
    // 写作辅助开关：高亮与自动完成默认开启，AI 行内提示默认关闭以节省请求
    const [loreHintsEnabled, setLoreHintsEnabled] = useState<boolean>(
      () => localStorage.getItem(LocalStorageKeys.LORE_HINTS_ENABLED) !== 'false'
    )
    const [loreAutocompleteEnabled, setLoreAutocompleteEnabled] = useState<boolean>(
      () => localStorage.getItem(LocalStorageKeys.LORE_AUTOCOMPLETE_ENABLED) !== 'false'
    )
    const [aiHintEnabled, setAiHintEnabled] = useState(false)
    // 自定义行内续写提示词：空字符串表示使用内置默认
    const [aiHintPrompt, setAiHintPrompt] = useState('')
    // 行内提示独立使用的 AI 服务与模型；空值表示跟随 AI 写作面板
    const [aiHintProfileId, setAiHintProfileId] = useState('')
    const [aiHintModel, setAiHintModel] = useState('')
    // 写作辅助弹窗可选的 AI 服务配置
    const [aiProfiles, setAiProfiles] = useState<LoreAIProfile[]>([])
    // AI 行内提示是否正在请求模型：状态栏图标据此转圈
    const [aiHintBusy, setAiHintBusy] = useState(false)
    const aiHintPartialAcceptLabel =
      getAIHintPartialAcceptKey(navigator.platform) === 'Alt-ArrowRight' ? 'Option+→' : 'Ctrl+→'
    // 正文行距：默认 2.1，用户选择会持久化到 localStorage
    const [lineHeight, setLineHeight] = useState<number>(() => {
      const stored = Number(localStorage.getItem(LocalStorageKeys.NOVEL_LINE_HEIGHT))
      return Number.isFinite(stored) && stored >= 1.4 && stored <= 3 ? stored : 2.1
    })
    // 行内提示词编辑弹窗：打开状态与草稿内容
    const [hintPromptOpen, setHintPromptOpen] = useState(false)
    const [hintPromptDraft, setHintPromptDraft] = useState('')
    // 旧版 .role 角色库转换出的设定条目：与设定库合并后供写作辅助使用
    const [legacyRoleEntities, setLegacyRoleEntities] = useState<LoreEntity[]>([])

    // 工作区变化时扫描 .role 文件；只读加载，不修改角色库内容
    useEffect(() => {
      let cancelled = false
      setLegacyRoleEntities([])
      if (!workspacePath) return

      void loadLegacyRoleEntities(workspacePath).then((entities) => {
        if (!cancelled) setLegacyRoleEntities(entities)
      })

      return () => {
        cancelled = true
      }
    }, [workspacePath])

    // 从主进程读取编辑器偏好：AI 行内提示开关与提示词存 userData，避免 localStorage 丢失
    useEffect(() => {
      let cancelled = false

      void window.api
        .getEditorSettings()
        .then((settings) => {
          if (cancelled) return

          let enabled = settings.aiInlineHintEnabled
          let prompt = settings.aiInlineHintPrompt
          const patch: EditorSettings = {}

          // 首次升级：文件里没有值时，从旧 localStorage 迁移一次
          if (typeof enabled !== 'boolean') {
            const legacy = localStorage.getItem(LocalStorageKeys.AI_INLINE_HINT_ENABLED)
            if (legacy === 'true' || legacy === 'false') {
              enabled = legacy === 'true'
              patch.aiInlineHintEnabled = enabled
            }
          }
          if (typeof prompt !== 'string') {
            const legacy = localStorage
              .getItem(LocalStorageKeys.AI_INLINE_HINT_SYSTEM_PROMPT)
              ?.trim()
            if (legacy) {
              prompt = legacy
              patch.aiInlineHintPrompt = legacy
            }
          }

          if (typeof enabled === 'boolean') setAiHintEnabled(enabled)
          if (typeof prompt === 'string') setAiHintPrompt(prompt)
          // 读取行内提示独立配置；旧版本没有这两个字段时保持空值跟随写作面板
          if (typeof settings.aiInlineHintProfileId === 'string') {
            setAiHintProfileId(settings.aiInlineHintProfileId)
          }
          if (typeof settings.aiInlineHintModel === 'string') {
            setAiHintModel(settings.aiInlineHintModel)
          }

          if (Object.keys(patch).length > 0) {
            void window.api.saveEditorSettings(patch)
          }
        })
        .catch((error) => {
          console.error('读取编辑器设置失败', error)
        })

      return () => {
        cancelled = true
      }
    }, [])

    // 打开写作辅助弹窗时刷新 AI 服务列表，保证新添加的配置能立即出现
    useEffect(() => {
      if (!loreMenuOpen) return
      let cancelled = false

      void window.api
        .getLoreAISettings()
        .then((settings) => {
          if (!cancelled) setAiProfiles(settings.profiles)
        })
        .catch((error) => {
          console.error('读取 AI 服务配置失败', error)
        })

      return () => {
        cancelled = true
      }
    }, [loreMenuOpen])

    // 主进程右键菜单点击“创建资料”后回传选中文本，打开快捷创建弹窗
    useEffect(() => {
      return window.api.onCreateLoreFromSelection((text) => {
        setLoreCreateText(text)
        setLoreCreateOpen(true)
      })
    }, [])

    // 设定库条目 + 旧版角色条目：按名称去重，设定库优先
    const assistEntities = useMemo(() => {
      const seen = new Set<string>()
      const merged: LoreEntity[] = []
      for (const entity of [...lore.entities, ...legacyRoleEntities]) {
        const key = entity.name.trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        merged.push(entity)
      }
      return merged
    }, [lore.entities, legacyRoleEntities])

    // 行内提示当前选择的服务配置；空 id 表示跟随 AI 写作面板
    const aiHintProfile = useMemo(
      () => aiProfiles.find((profile) => profile.id === aiHintProfileId),
      [aiProfiles, aiHintProfileId]
    )
    // 行内提示可切换的模型：当前服务的默认模型由空值占位，其余来自已启用模型
    const aiHintModelOptions = useMemo(
      () => (aiHintProfile ? Array.from(new Set(aiHintProfile.enabledModels)) : []),
      [aiHintProfile]
    )

    // 关闭 AI 提示时立即结束状态栏的忙碌图标
    useEffect(() => {
      if (!aiHintEnabled) setAiHintBusy(false)
    }, [aiHintEnabled])
    // 最近一次自动保存的时间，仅用于工具栏提示
    const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null)
    const lastSavedContent = useRef('')
    // 记录当前已加载的章节 id：章节元数据（如重命名）变化时不应重新加载内容，避免覆盖未保存的编辑
    const loadedChapterIdRef = useRef<string | null>(null)

    // 加载章节内容：仅在切换章节时执行，同一章节的 initialContent 更新不触发
    useEffect(() => {
      if (loadedChapterIdRef.current === props.chapterInfo.id) return
      loadedChapterIdRef.current = props.chapterInfo.id

      if (props.initialContent !== undefined) {
        // 使用预加载的内容
        setContent(props.initialContent)
        lastSavedContent.current = props.initialContent
        setIsDirty(false)
        setIsLoading(false)
      } else {
        loadChapterContent()
      }
    }, [props.chapterInfo.id, props.initialContent])

    const loadChapterContent = async (): Promise<void> => {
      setIsLoading(true)
      try {
        const filePath = `${props.novelPath}/${props.chapterInfo.file}`
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const fileContent = await window.api.readFile(filePath)
        setContent(fileContent)
        lastSavedContent.current = fileContent
        setIsDirty(false)
      } catch (error) {
        message.error('加载章节内容失败')
        console.error(error)
      } finally {
        setIsLoading(false)
      }
    }

    // 保存章节内容
    // silent 为 true 时用于自动保存：不弹全局成功提示，只在工具栏展示时间
    const saveContent = useCallback(
      async (silent = false): Promise<boolean> => {
        // 没有修改时直接视为成功，避免无意义的写盘
        if (!isDirty) return true

        setIsSaving(true)
        try {
          const success = await props.onSave(content)
          if (success) {
            lastSavedContent.current = content
            setIsDirty(false)
            if (silent) {
              // 自动保存只更新时间提示
              setLastAutoSavedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
            } else {
              message.success('保存成功')
            }
            return true
          }
          message.error(silent ? '自动保存失败' : '保存失败')
          return false
        } catch (error) {
          message.error(silent ? '自动保存失败' : '保存失败')
          console.error(error)
          return false
        } finally {
          setIsSaving(false)
        }
      },
      [content, isDirty, props]
    )

    // 内容变化
    const handleContentChange = (newContent: string): void => {
      setContent(newContent)
      setIsDirty(newContent !== lastSavedContent.current)
      props.onContentChange(newContent)
    }

    // 计算字数（去除 Markdown 标记）
    const calculateWordCount = (
      text: string
    ): { chinese: number; english: number; total: number } => {
      // 去除 Markdown 语法
      const cleanText = text
        .replace(/#{1,6}\s/g, '') // 标题
        .replace(/\*\*(.+?)\*\*/g, '$1') // 粗体
        .replace(/\*(.+?)\*/g, '$1') // 斜体
        .replace(/~~(.+?)~~/g, '$1') // 删除线
        .replace(/`(.+?)`/g, '$1') // 行内代码
        .replace(/```[\s\S]*?```/g, '') // 代码块
        .replace(/\[(.+?)\]\(.+?\)/g, '$1') // 链接
        .replace(/!\[.+?\]\(.+?\)/g, '') // 图片
        .replace(/\|.+\|/g, '') // 表格
        .replace(/>\s/g, '') // 引用
        .replace(/-\s/g, '') // 列表
        .replace(/\d+\.\s/g, '') // 有序列表
        .trim()

      // 中文字符数
      const chineseChars = (cleanText.match(/[\u4e00-\u9fa5]/g) || []).length

      // 英文单词数
      const englishWords = (cleanText.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[a-zA-Z]+/g) || [])
        .length

      return {
        chinese: chineseChars,
        english: englishWords,
        total: chineseChars + englishWords
      }
    }

    const wordCount = calculateWordCount(content)
    // 假设阅读速度：中文 400字/分钟，英文 200词/分钟
    const readingTimeMinutes = Math.ceil(wordCount.chinese / 400 + wordCount.english / 200)

    // AI 写作参考的大纲：全书总大纲 + 当前章节所属卷的大纲
    const outlineContext = useMemo(() => {
      const sections: string[] = []
      const overall = props.overallOutline?.trim()
      if (overall) sections.push(`【全书总大纲】\n${overall}`)

      const volume = props.chapterVolumes.find((item) =>
        item.chapters.some((chapter) => chapter.id === props.chapterInfo.id)
      )
      const volumeOutline = volume?.outline?.trim()
      if (volume && volumeOutline) {
        sections.push(`【当前卷大纲 · ${volume.title}】\n${volumeOutline}`)
      }
      return sections.join('\n\n')
    }, [props.overallOutline, props.chapterVolumes, props.chapterInfo.id])

    // 菜单命令与键盘快捷键：Cmd+I 打开快速写剧情浮层
    useEffect(() => {
      return core.bus.on('menu:quick-plot', () => setQuickPlotOpen(true))
    }, [core])

    // 切换章节时关闭浮层，同时取消进行中的生成流
    useEffect(() => {
      setQuickPlotOpen(false)
    }, [props.chapterInfo.id])

    // 键盘快捷键：Ctrl+S / Cmd+S 保存；Ctrl+I / Cmd+I 唤起快速写剧情
    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent): void => {
        const key = event.key.toLowerCase()
        if ((event.ctrlKey || event.metaKey) && key === 's') {
          event.preventDefault()
          saveContent()
        } else if ((event.ctrlKey || event.metaKey) && key === 'i') {
          event.preventDefault()
          setQuickPlotOpen(true)
        }
      }

      document.addEventListener('keydown', handleKeyDown)
      return () => {
        document.removeEventListener('keydown', handleKeyDown)
      }
    }, [saveContent])

    // 自动保存：停止输入 AUTO_SAVE_DELAY 毫秒后静默保存
    // 依赖 content 使每次输入都会重置计时，实现防抖
    useEffect(() => {
      if (!autoSave || !isDirty || isSaving || isLoading) return

      const timer = window.setTimeout(() => {
        void saveContent(true)
      }, AUTO_SAVE_DELAY)

      return () => window.clearTimeout(timer)
    }, [autoSave, isDirty, isSaving, isLoading, content, saveContent])

    // 切换自动保存开关并持久化，下次打开仍保持该设置
    const handleToggleAutoSave = (checked: boolean): void => {
      setAutoSave(checked)
      localStorage.setItem(LocalStorageKeys.NOVEL_AUTO_SAVE, String(checked))
    }

    // 写作辅助开关：状态与持久化键一一对应
    const handleToggleLoreHints = (checked: boolean): void => {
      setLoreHintsEnabled(checked)
      localStorage.setItem(LocalStorageKeys.LORE_HINTS_ENABLED, String(checked))
    }

    const handleToggleLoreAutocomplete = (checked: boolean): void => {
      setLoreAutocompleteEnabled(checked)
      localStorage.setItem(LocalStorageKeys.LORE_AUTOCOMPLETE_ENABLED, String(checked))
    }

    const handleToggleAiHint = (checked: boolean): void => {
      setAiHintEnabled(checked)
      // 开关状态持久化到 userData，避免 localStorage 损坏或来源变化导致丢失
      void window.api.saveEditorSettings({ aiInlineHintEnabled: checked }).catch((error) => {
        console.error('保存 AI 提示开关失败', error)
      })
    }

    /** 切换行内提示服务：清空模型，改用该服务的默认模型 */
    const handleAiHintProfileChange = useCallback((profileId: string): void => {
      setAiHintProfileId(profileId)
      setAiHintModel('')
      void window.api
        .saveEditorSettings({ aiInlineHintProfileId: profileId, aiInlineHintModel: '' })
        .catch((error) => {
          console.error('保存行内提示服务失败', error)
        })
    }, [])

    /** 切换行内提示模型；空字符串表示使用所选服务的默认模型 */
    const handleAiHintModelChange = useCallback((model: string): void => {
      setAiHintModel(model)
      void window.api.saveEditorSettings({ aiInlineHintModel: model }).catch((error) => {
        console.error('保存行内提示模型失败', error)
      })
    }, [])

    // 点击状态栏图标：立即重试一次 AI 行内建议
    const handleRequestAIHint = (): void => {
      if (!aiHintEnabled || aiHintBusy) return
      codeMirrorRef.current?.requestAIHint()
    }

    /** 调整正文行距并持久化 */
    const handleLineHeightChange = (value: number): void => {
      setLineHeight(value)
      localStorage.setItem(LocalStorageKeys.NOVEL_LINE_HEIGHT, String(value))
    }

    /** 打开提示词编辑弹窗，载入当前生效内容 */
    const openHintPromptEditor = (): void => {
      setHintPromptDraft(aiHintPrompt.trim() || DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT)
      setHintPromptOpen(true)
    }

    /** 保存提示词；留空或与默认一致时清除自定义，回退内置默认 */
    const saveHintPrompt = (): void => {
      const value = hintPromptDraft.trim()
      const custom =
        !value || value === DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT.trim()
          ? ''
          : value.slice(0, EDITOR_SETTINGS_MAX_PROMPT_LENGTH)

      setAiHintPrompt(custom)
      setHintPromptOpen(false)
      void window.api
        .saveEditorSettings({ aiInlineHintPrompt: custom })
        .then(() => {
          message.success(custom ? '提示词已保存' : '已使用默认提示词')
        })
        .catch((error) => {
          console.error('保存行内提示词失败', error)
          message.error('提示词保存失败')
        })
    }

    /** 恢复默认：清除自定义内容并立即生效，同时把默认内容填回编辑框 */
    const restoreHintPrompt = (): void => {
      setAiHintPrompt('')
      setHintPromptDraft(DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT)
      void window.api.saveEditorSettings({ aiInlineHintPrompt: '' }).catch((error) => {
        console.error('恢复默认提示词失败', error)
      })
      message.success('已恢复默认提示词')
    }

    // 向父组件同步未保存状态
    useEffect(() => {
      props.onDirtyChange?.(isDirty)
    }, [isDirty])

    // 暴露命令式方法：父组件在切换章节前调用 isDirty / save
    useImperativeHandle(
      ref,
      () => ({
        isDirty: () => isDirty,
        save: saveContent,
        // 复用 AI 写作同一条桥接通道，在光标处插入工具发送的文本
        insertText: (text: string): boolean => editorBridge.insertText(text),
        // 供说话工具分析当前章节中出现的人物
        getContent: () => content
      }),
      [isDirty, saveContent, editorBridge, content]
    )

    if (isLoading) {
      return (
        <div className="h-full w-full flex justify-center items-center bg-base-200">
          <LoadingOutlined className="animate-spin text-3xl" />
        </div>
      )
    }

    return (
      <div className="h-full w-full min-w-0 overflow-hidden flex flex-col">
        {/* 工具栏 */}
        <div className="flex min-w-0 items-center justify-between gap-3 overflow-x-auto whitespace-nowrap px-4 py-2 bg-base-300 border-b border-base-300">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-base-content">{props.chapterInfo.title}</span>
            {isDirty && (
              <span className="text-xs text-orange-500 bg-orange-100 px-2 py-0.5 rounded">
                未保存
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <div className="relative">
              <button
                type="button"
                className={`btn btn-sm ${loreMenuOpen ? 'btn-primary' : 'btn-ghost'}`}
                title="写作辅助与设定工具"
                aria-expanded={loreMenuOpen}
                onClick={() => setLoreMenuOpen((open) => !open)}
              >
                <TagsOutlined />
                辅助
              </button>
              {loreMenuOpen && (
                <>
                  <button
                    type="button"
                    className="fixed inset-0 z-40 cursor-default"
                    aria-label="关闭写作辅助菜单"
                    onClick={() => setLoreMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full z-50 mt-2 w-72 space-y-1 rounded-box border border-base-300 bg-base-100 p-3 shadow-xl">
                    <h3 className="font-semibold">写作辅助</h3>
                    <div className="flex items-center justify-between gap-3 py-1">
                      <span className="text-xs text-base-content/70">设定高亮</span>
                      <input
                        type="checkbox"
                        className="toggle toggle-sm toggle-primary"
                        checked={loreHintsEnabled}
                        onChange={(event) => handleToggleLoreHints(event.target.checked)}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 py-1">
                      <span className="text-xs text-base-content/70">自动完成</span>
                      <input
                        type="checkbox"
                        className="toggle toggle-sm toggle-primary"
                        checked={loreAutocompleteEnabled}
                        onChange={(event) => handleToggleLoreAutocomplete(event.target.checked)}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 py-1">
                      <span className="text-xs text-base-content/70">AI 行内提示</span>
                      <input
                        type="checkbox"
                        className="toggle toggle-sm toggle-primary"
                        checked={aiHintEnabled}
                        onChange={(event) => handleToggleAiHint(event.target.checked)}
                      />
                    </div>
                    {/* 行内提示独立服务：不选则跟随 AI 写作面板的当前选择 */}
                    {aiHintEnabled && (
                      <>
                        <div className="flex items-center justify-between gap-3 py-1">
                          <span className="text-xs text-base-content/70">提示服务</span>
                          <select
                            className="select select-bordered select-xs w-36"
                            value={aiHintProfileId}
                            onChange={(event) => handleAiHintProfileChange(event.target.value)}
                          >
                            <option value="">跟随写作配置</option>
                            {aiProfiles.map((profile) => (
                              <option key={profile.id} value={profile.id}>
                                {profile.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-1">
                          <span className="text-xs text-base-content/70">提示模型</span>
                          <select
                            className="select select-bordered select-xs w-36"
                            value={aiHintModel}
                            disabled={!aiHintProfile}
                            onChange={(event) => handleAiHintModelChange(event.target.value)}
                          >
                            <option value="">
                              {aiHintProfile ? `默认（${aiHintProfile.model}）` : '跟随写作配置'}
                            </option>
                            {aiHintModelOptions.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                          </select>
                        </div>
                        {aiProfiles.length === 0 && (
                          <div className="text-[11px] text-base-content/50">
                            还没有 AI 服务，请先在 AI 写作面板的配置中添加。
                          </div>
                        )}
                      </>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => {
                          setLoreMenuOpen(false)
                          openHintPromptEditor()
                        }}
                      >
                        <EditOutlined />
                        提示词设置
                      </button>
                    </div>
                    <div className="text-[11px] leading-4 text-base-content/50">
                      设定高亮会在名称下显示虚线，悬停查看资料；AI
                      行内提示在停笔后给出灰色续写建议，{aiHintPartialAcceptLabel} 逐词接受、Tab
                      全部接受、Esc 忽略。
                    </div>
                    <div className="flex items-center justify-between gap-3 py-1">
                      <span className="text-xs text-base-content/70">行距</span>
                      <select
                        className="select select-bordered select-xs w-28"
                        value={lineHeight}
                        onChange={(event) => handleLineHeightChange(Number(event.target.value))}
                      >
                        <option value={1.7}>1.7 紧凑</option>
                        <option value={1.9}>1.9</option>
                        <option value={2.1}>2.1 标准</option>
                        <option value={2.4}>2.4 宽松</option>
                      </select>
                    </div>
                    <div className="my-2 h-px bg-base-300" />
                    <button
                      type="button"
                      className="btn btn-sm w-full"
                      onClick={() => {
                        setLoreMenuOpen(false)
                        setExtractModalOpen(true)
                      }}
                    >
                      <RobotOutlined />
                      从本章提取设定
                    </button>
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              className={`btn btn-sm ${aiWritingOpen ? 'btn-primary' : 'btn-ghost'}`}
              title="AI 写作：续写、润色、扩写、缩写"
              aria-pressed={aiWritingOpen}
              onClick={() => setAiWritingOpen((prev) => !prev)}
            >
              <EditOutlined />
              AI 写作
            </button>
            {lastAutoSavedAt && (
              <span className="text-xs text-base-content/50">已自动保存 {lastAutoSavedAt}</span>
            )}
            <label
              className="flex items-center gap-1 text-xs text-base-content/70"
              title="开启后停止输入 3 秒自动保存"
            >
              <input
                type="checkbox"
                className="toggle toggle-xs toggle-primary"
                checked={autoSave}
                onChange={(event) => handleToggleAutoSave(event.target.checked)}
              />
              自动保存
            </label>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              title="保存 (Ctrl/Cmd+S)"
              onClick={() => void saveContent()}
              disabled={isSaving || !isDirty}
            >
              <SaveOutlined />
              {isSaving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>

        {/* Markdown 格式工具栏：命令直接作用于 CodeMirror 选区 */}
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap px-3 py-1 bg-base-100 border-b border-base-300 shrink-0">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="撤销"
            onClick={() => codeMirrorRef.current?.undo()}
          >
            <UndoOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="重做"
            onClick={() => codeMirrorRef.current?.redo()}
          >
            <RedoOutlined />
          </button>
          <span className="mx-1 h-4 w-px bg-base-300" />
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="粗体"
            onClick={() => codeMirrorRef.current?.wrapSelection('**', '**', '粗体')}
          >
            <BoldOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="斜体"
            onClick={() => codeMirrorRef.current?.wrapSelection('*', '*', '斜体')}
          >
            <ItalicOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="删除线"
            onClick={() => codeMirrorRef.current?.wrapSelection('~~', '~~', '删除线')}
          >
            <StrikethroughOutlined />
          </button>
          <span className="mx-1 h-4 w-px bg-base-300" />
          {[1, 2, 3].map((level) => (
            <button
              key={level}
              type="button"
              className="btn btn-ghost btn-xs font-medium"
              title={`${level} 级标题`}
              onClick={() => codeMirrorRef.current?.setHeading(level)}
            >
              H{level}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-base-300" />
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="引用"
            onClick={() => codeMirrorRef.current?.toggleLinePrefix('> ')}
          >
            引用
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="无序列表"
            onClick={() => codeMirrorRef.current?.toggleLinePrefix('- ')}
          >
            <UnorderedListOutlined />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="有序列表"
            onClick={() => codeMirrorRef.current?.toggleLinePrefix('1. ')}
          >
            <OrderedListOutlined />
          </button>
          <span className="mx-1 h-4 w-px bg-base-300" />
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            title="链接"
            onClick={() => codeMirrorRef.current?.insertLink()}
          >
            <LinkOutlined />
          </button>
          <span className="ml-auto text-[11px] text-base-content/50">Markdown</span>
        </div>

        {/* 编辑器与 AI 写作面板：拖拽分隔条调整 AI 面板宽度 */}
        <div ref={splitterRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <div className="h-full min-w-0 flex-1 overflow-hidden">
            <CodeMirrorNovelEditor
              // 切换章节时重新挂载，避免把上一章内容带进新章节
              key={props.chapterInfo.id}
              ref={codeMirrorRef}
              value={content}
              onChange={handleContentChange}
              bridge={editorBridge}
              loreEntities={assistEntities}
              loreTypes={lore.types}
              workspacePath={workspacePath}
              loreHintsEnabled={loreHintsEnabled}
              loreAutocompleteEnabled={loreAutocompleteEnabled}
              aiHintEnabled={aiHintEnabled}
              aiHintSystemPrompt={aiHintPrompt}
              aiHintProfileId={aiHintProfileId}
              aiHintModel={aiHintModel}
              lineHeight={lineHeight}
              onOpenLoreDetail={setLoreDetailEntity}
              onAIHintBusyChange={setAiHintBusy}
              // 右键菜单交给主进程弹出原生菜单，选中文本可创建资料
              onContextMenu={(payload) => window.api.showEditorContextMenu(payload)}
            />
          </div>
          {showAiPanel && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="调整 AI 写作面板宽度"
                className="w-1 shrink-0 cursor-col-resize bg-base-300 transition-colors hover:bg-primary active:bg-primary"
                onPointerDown={(event) => {
                  resizeStart.current = { x: event.clientX, width: renderedAiPanelWidth }
                  event.currentTarget.setPointerCapture(event.pointerId)
                }}
                onPointerMove={(event) => {
                  if (!resizeStart.current) return
                  setAiPanelWidth(
                    clampPaneWidth({
                      desired:
                        resizeStart.current.width +
                        resizeStart.current.x -
                        event.clientX,
                      containerWidth,
                      minWidth: AI_PANEL_MIN_WIDTH,
                      maxWidth: AI_PANEL_MAX_WIDTH,
                      otherPaneMinWidth: EDITOR_MIN_WIDTH
                    })
                  )
                }}
                onPointerUp={() => {
                  resizeStart.current = null
                  savePanelWidth(LocalStorageKeys.AI_WRITING_PANEL_WIDTH, aiPanelWidth)
                }}
                onPointerCancel={() => {
                  resizeStart.current = null
                  savePanelWidth(LocalStorageKeys.AI_WRITING_PANEL_WIDTH, aiPanelWidth)
                }}
              />
              <div
                className="h-full shrink-0 overflow-hidden border-l border-base-300"
                style={{ width: renderedAiPanelWidth }}
              >
                <AIWritingPanel
                  // 切换章节时重置面板内的动作与结果
                  key={props.chapterInfo.id}
                  bridge={editorBridge}
                  novelPath={props.novelPath}
                  chapterTitle={props.chapterInfo.title}
                  chapterId={props.chapterInfo.id}
                  chapterVolumes={props.chapterVolumes}
                  outlineContext={outlineContext}
                  onClose={() => setAiWritingOpen(false)}
                />
              </div>
            </>
          )}
        </div>

        {/* 快捷符号条：点击符号插入到正文光标处 */}
        <SymbolInputBar onInsert={(text) => codeMirrorRef.current?.insertMarkdown(text)} />

        {/* 字数统计 */}
        <div className="min-w-0 overflow-x-auto whitespace-nowrap px-4 py-2 bg-base-200 border-t border-base-300 text-sm text-base-content/60 flex items-center gap-4">
          <span className="flex items-center gap-1" title="中文字数">
            <FileTextOutlined />
            {wordCount.chinese.toLocaleString()} 字
          </span>
          <span className="h-4 w-px bg-base-300" />
          <span title="英文单词数">{wordCount.english.toLocaleString()} 词</span>
          <span className="h-4 w-px bg-base-300" />
          <span className="flex items-center gap-1" title="预计阅读时间">
            <ClockCircleOutlined />约 {readingTimeMinutes} 分钟
          </span>
          <span className="h-4 w-px bg-base-300" />
          {/* AI 行内提示状态：请求模型时图标转圈，空闲时点击可重试 */}
          <button
            title={
              !aiHintEnabled
                ? 'AI 行内提示已关闭'
                : aiHintBusy
                  ? 'AI 行内提示生成中'
                  : 'AI 行内提示已开启，点击重新生成'
            }
            type="button"
            onClick={handleRequestAIHint}
            // 阻止按钮抢走编辑器焦点，保证建议出现后可直接用键盘接受
            onMouseDown={(event) => event.preventDefault()}
            disabled={!aiHintEnabled || aiHintBusy}
            className={`flex items-center gap-1 border-0 bg-transparent p-0 ${
              aiHintBusy
                ? 'text-indigo-500'
                : aiHintEnabled
                  ? 'cursor-pointer text-base-content/60 hover:text-indigo-500'
                  : 'text-base-content/30'
            }`}
          >
            {aiHintBusy ? <LoadingOutlined className="animate-spin" /> : <RobotOutlined />}
            AI 提示
          </button>
          {isDirty && (
            <>
              <span className="h-4 w-px bg-base-300" />
              <span className="text-orange-500">• 有未保存的更改</span>
            </>
          )}
        </div>

        {/* AI 设定提取弹窗：仅在需要时挂载，避免无谓的隐藏动画 */}
        {extractModalOpen && (
          <LoreExtractModal
            chapterTitle={props.chapterInfo.title}
            content={content}
            onClose={() => setExtractModalOpen(false)}
          />
        )}

        {/* 设定详情弹窗：从悬停卡进入，只读查看完整资料 */}
        <LoreDetailModal
          open={loreDetailEntity !== null}
          entity={loreDetailEntity}
          types={lore.types}
          entities={assistEntities}
          workspacePath={workspacePath}
          onClose={() => setLoreDetailEntity(null)}
        />

        {/* 从编辑器选中文本创建资料 */}
        <LoreQuickCreateModal
          open={loreCreateOpen}
          initialText={loreCreateText}
          onClose={() => setLoreCreateOpen(false)}
        />

        {/* 行内提示词编辑：自定义系统提示词，留空保存会回退默认 */}
        <ModalDialog
          title="AI 行内提示词"
          open={hintPromptOpen}
          onClose={() => setHintPromptOpen(false)}
          width={560}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={restoreHintPrompt}>
                恢复默认
              </button>
              <button type="button" className="btn" onClick={() => setHintPromptOpen(false)}>
                取消
              </button>
              <button type="button" className="btn btn-primary" onClick={saveHintPrompt}>
                保存
              </button>
            </>
          }
        >
          <p className="text-xs text-base-content/60 mb-2">
            这段内容会作为系统提示词随行内续写请求发送；留空保存会回退到默认提示词。
          </p>
          <textarea
            className="textarea textarea-bordered min-h-48 w-full mb-1"
            value={hintPromptDraft}
            onChange={(event) => setHintPromptDraft(event.target.value)}
            rows={8}
            maxLength={4000}
            placeholder={DEFAULT_AI_INLINE_HINT_SYSTEM_PROMPT}
          />
          <div className="text-right text-xs text-base-content/50">
            {hintPromptDraft.length} / 4000
          </div>
        </ModalDialog>

        {/* Cmd+I 快速剧情浮层：一次性流式草稿，可直接插入正文 */}
        <QuickPlotPalette
          open={quickPlotOpen}
          onClose={() => setQuickPlotOpen(false)}
          bridge={editorBridge}
          novelPath={props.novelPath}
          chapterTitle={props.chapterInfo.title}
          chapterId={props.chapterInfo.id}
          outlineContext={outlineContext}
        />
      </div>
    )
  }
)

NovelEditor.displayName = 'NovelEditor'
