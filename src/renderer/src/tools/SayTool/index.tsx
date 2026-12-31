import { message } from '../../components/notifications'
import { JSX, useEffect, useMemo, useRef, useState } from 'react'
import pinyin from 'pinyin'
import { ModalDialog } from '../../components/ModalDialog'
import { useLore } from '../../providers/LoreProvider'
import {
  getActiveEditorContent,
  insertIntoActiveEditor,
  subscribeActiveEditorChange
} from '../../editor/active-editor'
import { loadLegacyRoleEntities } from '../../utils/legacyRoleLore'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'
import { useToolAIWriting } from '../useToolAIWriting'
import {
  NameHandlePaneComponent,
  SpeakerListItem,
  SpeakerSource
} from './components/NameHandlePaneComponent'
import type { LoreEntity } from '../../../../utils/lore'

export interface SaveData {
  names: string[]
}

export interface userProps {
  name: string
  pinyinInitials: Array<Array<string>>
}

/** 说话工具草稿 */
interface SayDraft {
  currentUser: string
  currentTag: string
  talk: string
}

/** 引号标记选项 */
const QUOTE_TAG_OPTIONS = [
  { value: '""', label: '""' },
  { value: '《》', label: '《》' },
  { value: '[]', label: '[]' },
  { value: '()', label: '()' },
  { value: '{}', label: '{}' },
  { value: '「」', label: '「」' },
  { value: '『』', label: '『』' },
  { value: '〖〗', label: '〖〗' },
  { value: '【】', label: '【】' }
]

/** 规范化说话人列表：去空、去重，兼容旧数据 */
function normalizeNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    result.push(name)
  }
  return result
}

/** 判断是否全是英文字母（用于拼音首字母搜索） */
function isAlphabetic(value: string): boolean {
  return /^[A-Za-z]+$/.test(value)
}

/** 解析 AI 返回的台词：去掉编号、项目符号与包裹引号，去重并限制条数 */
function parseDialogueLines(text: string, limit: number): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    let value = line.trim()
    if (!value) continue
    value = value
      .replace(/^\d+[.、)．]\s*/, '')
      .replace(/^[-*•]\s*/, '')
      .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』]+$/g, '')
      .trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
    if (result.length >= limit) break
  }
  return result
}

/** 读取说话草稿；损坏或缺失时回退空草稿 */
function readSayDraft(): SayDraft {
  const fallback: SayDraft = { currentUser: '', currentTag: '""', talk: '' }
  try {
    const raw = localStorage.getItem(LocalStorageKeys.SAY_TOOL_DRAFT)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<SayDraft>
    return {
      currentUser: typeof parsed.currentUser === 'string' ? parsed.currentUser : '',
      currentTag:
        typeof parsed.currentTag === 'string' && parsed.currentTag ? parsed.currentTag : '""',
      talk: typeof parsed.talk === 'string' ? parsed.talk : ''
    }
  } catch {
    return fallback
  }
}

export const SayTool = (): JSX.Element => {
  const { lore, workspacePath } = useLore()

  // 说话人候选与当前输入；草稿在首次渲染前同步读取，避免先用空值覆盖旧草稿
  const initialDraft = useMemo(readSayDraft, [])
  const [userOptions, setUserOptions] = useState<string[]>([])
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1)
  const [currentUser, setCurrentUser] = useState(initialDraft.currentUser)
  const [currentTag, setCurrentTag] = useState(initialDraft.currentTag)
  const [talk, setTalk] = useState(initialDraft.talk)
  // 已保存的说话人
  const [saveData, setSaveData] = useState<SaveData>({ names: [] })
  // 拼音索引：用于首字母搜索
  const userListRef = useRef<userProps[]>([])

  // AI 台词面板
  const [aiOpen, setAiOpen] = useState(false)
  const [aiScene, setAiScene] = useState('')
  const [aiCount, setAiCount] = useState<1 | 3>(1)
  const [aiLines, setAiLines] = useState<string[]>([])
  const { streaming, streamText, generate, cancel } = useToolAIWriting()

  // 旧版角色库（.role 文件）转换出的条目：与设定库合并后作为候选与 AI 背景
  const [legacyRoleEntities, setLegacyRoleEntities] = useState<LoreEntity[]>([])
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  // 工作区变化时重新扫描角色库；只读加载，不修改 .role 文件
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

  // 设定库与角色库人物：同名时设定库优先，并记录来源用于列表标识
  const characterData = useMemo(() => {
    const list: LoreEntity[] = []
    const sourceMap = new Map<string, SpeakerSource>()
    const entityMap = new Map<string, LoreEntity>()
    const seen = new Set<string>()

    /** 按顺序收集人物，同名只保留先出现的一条 */
    const addEntities = (entities: LoreEntity[], source: SpeakerSource): void => {
      for (const entity of entities) {
        if (entity.type !== 'character') continue
        const name = entity.name.trim()
        if (!name) continue
        const key = name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        list.push(entity)
        sourceMap.set(key, source)
        entityMap.set(key, entity)
      }
    }

    // 先收集设定库，保证同名时设定库优先
    addEntities(lore.entities, 'lore')
    addEntities(legacyRoleEntities, 'role')
    return { list, sourceMap, entityMap }
  }, [lore.entities, legacyRoleEntities])

  // 合并后的人物列表（AI 背景与章节别名匹配使用）
  const characters = characterData.list

  // 说话人候选：已保存的说话人 + 设定库/角色库人物，按名称去重
  const speakerCandidates = useMemo(() => {
    const names: string[] = []
    const seen = new Set<string>()
    for (const rawName of [...saveData.names, ...characters.map((entity) => entity.name)]) {
      const name = rawName.trim()
      if (!name || seen.has(name)) continue
      seen.add(name)
      names.push(name)
    }
    return names
  }, [saveData.names, characters])

  // 当前章节正文：用于把章节中出现过的说话人排到最前
  const [chapterText, setChapterText] = useState('')

  useEffect(() => {
    /** 重新读取当前激活章节正文 */
    const refreshChapter = (): void => {
      const next = getActiveEditorContent() ?? ''
      // 内容未变化时不触发重排，避免无谓抖动
      setChapterText((prev) => (prev === next ? prev : next))
    }

    refreshChapter()
    return subscribeActiveEditorChange(refreshChapter)
  }, [])

  // 说话人列表项：区分来源、是否出现在当前章节，并按“本章 → 角色库 → 手动”排序
  const speakerItems = useMemo<SpeakerListItem[]>(() => {
    const items = speakerCandidates.map((name, index) => {
      const key = name.toLowerCase()
      const entity = characterData.entityMap.get(key)
      const source = characterData.sourceMap.get(key) ?? 'manual'

      // 章节匹配：姓名与角色别名都算，取最早出现位置用于组内排序
      const positions: number[] = []
      const nameIndex = chapterText.indexOf(name)
      if (nameIndex >= 0) positions.push(nameIndex)
      for (const alias of entity?.aliases ?? []) {
        const aliasText = alias.trim()
        if (!aliasText) continue
        const aliasIndex = chapterText.indexOf(aliasText)
        if (aliasIndex >= 0) positions.push(aliasIndex)
      }

      return {
        name,
        source,
        inChapter: positions.length > 0,
        chapterIndex: positions.length > 0 ? Math.min(...positions) : Number.MAX_SAFE_INTEGER,
        order: index
      }
    })

    items.sort((a, b) => {
      // 第一优先级：当前章节中出现过的人物，按正文中首次出现的位置
      if (a.inChapter !== b.inChapter) return a.inChapter ? -1 : 1
      if (a.inChapter && b.inChapter && a.chapterIndex !== b.chapterIndex) {
        return a.chapterIndex - b.chapterIndex
      }

      // 第二优先级：设定库/角色库加载的人物；手动添加的排最后
      const aLoaded = a.source !== 'manual'
      const bLoaded = b.source !== 'manual'
      if (aLoaded !== bLoaded) return aLoaded ? -1 : 1
      return a.order - b.order
    })

    // 只把组件需要的字段传出去
    return items.map(({ name, source, inChapter }) => ({ name, source, inChapter }))
  }, [speakerCandidates, characterData, chapterText])

  // 按排序后的名称重建拼音索引与下拉候选
  const speakerNames = useMemo(() => speakerItems.map((item) => item.name), [speakerItems])

  /** 重建拼音索引与候选列表 */
  function updateUserOptions(names: string[]): void {
    // 每个汉字生成一组可能的拼音首字母，启用多音字
    userListRef.current = names.map((name) => {
      try {
        return {
          name,
          pinyinInitials: pinyin(name, {
            style: pinyin.STYLE_FIRST_LETTER,
            heteronym: true
          })
        }
      } catch {
        return { name, pinyinInitials: [] }
      }
    })
    setUserOptions(userListRef.current.map((item) => item.name))
  }

  /** 读取说话人列表 */
  function readLocalStorage(): void {
    try {
      const raw = localStorage.getItem(LocalStorageKeys.SAY_DATA)
      const parsed = raw ? (JSON.parse(raw) as Partial<SaveData>) : {}
      setSaveData({ names: normalizeNames(parsed.names) })
    } catch (error) {
      console.error('读取说话人失败:', error)
      setSaveData({ names: [] })
    }
  }

  /** 应用并保存说话人列表 */
  function applySaveData(data: SaveData): void {
    setSaveData(data)
    try {
      localStorage.setItem(LocalStorageKeys.SAY_DATA, JSON.stringify(data))
    } catch (error) {
      console.error('保存说话人失败:', error)
    }
  }

  // 首次挂载：读取说话人列表（草稿已由 useState 初始化时读取）
  useEffect(() => {
    readLocalStorage()
  }, [])

  // 排序或候选变化时重建拼音索引
  useEffect(() => {
    updateUserOptions(speakerNames)
    // updateUserOptions 只依赖传入的候选列表，无需加入依赖
  }, [speakerNames])

  // 已保存列表里若存在与角色库同名的旧数据，从手动列表移除；它们仍作为受保护的角色项显示
  useEffect(() => {
    if (characters.length === 0) return
    const loaded = new Set(characters.map((entity) => entity.name.trim()))
    setSaveData((prev) => {
      const nextNames = prev.names.filter((name) => !loaded.has(name))
      if (nextNames.length === prev.names.length) return prev
      const next = { names: nextNames }
      try {
        localStorage.setItem(LocalStorageKeys.SAY_DATA, JSON.stringify(next))
      } catch (error) {
        console.error('保存说话人失败:', error)
      }
      return next
    })
  }, [characters])

  // 自动保存草稿：说话人、引号标记、台词
  useEffect(() => {
    try {
      localStorage.setItem(
        LocalStorageKeys.SAY_TOOL_DRAFT,
        JSON.stringify({ currentUser, currentTag, talk })
      )
    } catch (error) {
      console.error('保存说话草稿失败:', error)
    }
  }, [currentUser, currentTag, talk])

  /** 按姓名或拼音首字母搜索说话人 */
  function handleSearch(value: string): void {
    const keyword = value.trim()
    if (!keyword) {
      updateUserOptions(speakerNames)
      setSuggestionsOpen(true)
      setActiveSuggestionIndex(-1)
      return
    }

    const lower = keyword.toLowerCase()
    const byPinyin = isAlphabetic(keyword)
    const matched = userListRef.current.filter((item) => {
      if (item.name.includes(keyword)) return true
      if (!byPinyin || item.pinyinInitials.length < lower.length) return false
      // 输入字母逐位匹配对应汉字的任一拼音首字母
      return lower.split('').every((letter, index) => {
        const initials = item.pinyinInitials[index] ?? []
        return initials.some((initial) => initial.toLowerCase() === letter)
      })
    })
    setUserOptions(matched.map((item) => item.name))
    setSuggestionsOpen(true)
    setActiveSuggestionIndex(-1)
  }

  /** 生成预览文本；未选择说话人时只输出带标记的台词，不显示说话人 */
  function renderResult(): string {
    const startTag = currentTag[0] ?? ''
    const endTag = currentTag[1] ?? ''
    const content = `${startTag}${talk}${endTag}`
    const speaker = currentUser.trim()
    return speaker ? `${speaker}: ${content}` : content
  }

  /** 判断是否为设定库/角色库加载的受保护说话人 */
  function isLoadedSpeaker(name: string): boolean {
    return characterData.sourceMap.has(name.trim().toLowerCase())
  }

  /** 新增说话人；返回是否真正新增 */
  function handleAddName(rawName: string): boolean {
    const name = rawName.trim()
    if (!name) {
      message.warning('请输入说话人名称')
      return false
    }
    // 已保存或角色库中已存在时直接选中，不重复添加
    if (speakerCandidates.includes(name)) {
      setCurrentUser(name)
      message.info('该说话人已存在')
      return false
    }
    applySaveData({ names: [...saveData.names, name] })
    // 添加后直接选中，方便继续输入台词
    setCurrentUser(name)
    message.success('添加成功')
    return true
  }

  /** 删除说话人 */
  function handleDeleteName(name: string): void {
    // 父组件兜底保护：角色库/设定库人物不可删除
    if (isLoadedSpeaker(name)) {
      message.warning('设定库/角色库人物不能删除')
      return
    }
    setDeleteTarget(name)
  }

  function confirmDeleteName(): void {
    if (!deleteTarget) return
    applySaveData({ names: saveData.names.filter((item) => item !== deleteTarget) })
    if (currentUser === deleteTarget) setCurrentUser('')
    message.success('删除成功')
    setDeleteTarget(null)
  }

  /** 重命名说话人；返回 false 让子组件保持编辑态 */
  function handleRenameName(oldName: string, rawNewName: string): boolean {
    // 父组件兜底保护：角色库/设定库人物不可重命名
    if (isLoadedSpeaker(oldName)) {
      message.warning('设定库/角色库人物不能重命名')
      return false
    }
    const name = rawNewName.trim()
    if (!name) {
      message.warning('名称不能为空')
      return false
    }
    if (name === oldName) return true
    if (speakerCandidates.includes(name)) {
      message.warning('该说话人已存在')
      return false
    }
    applySaveData({
      names: saveData.names.map((item) => (item === oldName ? name : item))
    })
    if (currentUser === oldName) setCurrentUser(name)
    message.success('重命名成功')
    return true
  }

  /** 使用说话人 */
  function handleUseName(name: string): void {
    setCurrentUser(name)
  }

  /** 复制结果；说话人可为空 */
  function handleCopy(): void {
    navigator.clipboard
      .writeText(renderResult())
      .then(() => message.success('已复制到剪贴板'))
      .catch(() => message.error('复制失败'))
  }

  /** 发送到当前激活的小说章节 */
  function handleSend(): void {
    // 插入失败通常是没有打开小说章节，明确提示而不是假装成功
    if (!insertIntoActiveEditor(renderResult())) {
      message.warning('请先打开一个小说章节，再发送')
      return
    }
    message.success('已发送到编辑器')
  }

  /** 发起 AI 台词生成 */
  async function handleAIGenerate(): Promise<void> {
    if (streaming) return
    const speaker = currentUser.trim()
    if (!speaker) {
      message.warning('请先选择或输入说话人')
      return
    }

    // 若设定库/角色库中存在同名人物，带上简介与详情作为角色背景
    const entity = characterData.entityMap.get(speaker.toLowerCase())
    const description = entity
      ? [entity.summary, entity.description].filter(Boolean).join('\n').slice(0, 800)
      : ''
    const systemPrompt =
      '你是小说对白助手。请只输出台词文本，每行一句，不要角色名、引号、编号或解释。'
    const userPrompt = [
      `角色：${speaker}`,
      `角色设定：${description || '（无）'}`,
      `情境或语气：${aiScene.trim() || '日常对话'}`,
      `请写 ${aiCount} 句符合角色口吻的台词，每行一句。`
    ].join('\n')

    setAiLines([])
    await generate({
      systemPrompt,
      userPrompt,
      temperature: 0.9,
      maxTokens: 1024,
      onDone: (text) => {
        const lines = parseDialogueLines(text, aiCount)
        if (lines.length === 0) {
          message.error('AI 未返回有效台词，请重试')
          return
        }
        setAiLines(lines)
        message.success('台词生成完成')
      },
      onError: (error) => message.error(error)
    })
  }

  return (
    <div className="box-border flex h-full gap-4 overflow-hidden p-4 pt-0">
      {/* 左侧：输入、预览与 AI 台词 */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-auto pr-1">
        <div className="grid grid-cols-2 gap-3">
          <div className="relative">
            <input
              className="input input-sm w-full"
              aria-label="说话人"
              aria-autocomplete="list"
              aria-controls="say-tool-speaker-options"
              aria-activedescendant={
                suggestionsOpen && activeSuggestionIndex >= 0
                  ? `say-tool-speaker-option-${activeSuggestionIndex}`
                  : undefined
              }
              aria-expanded={suggestionsOpen && userOptions.length > 0}
              placeholder="输入一个说话人"
              value={currentUser}
              onChange={(event) => {
                setCurrentUser(event.target.value)
                handleSearch(event.target.value)
              }}
              onFocus={() => {
                updateUserOptions(speakerNames)
                setSuggestionsOpen(true)
                setActiveSuggestionIndex(-1)
              }}
              onKeyDown={(event) => {
                if (!userOptions.length) return
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setSuggestionsOpen(true)
                  setActiveSuggestionIndex((index) => (index + 1) % userOptions.length)
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setSuggestionsOpen(true)
                  setActiveSuggestionIndex((index) =>
                    index <= 0 ? userOptions.length - 1 : index - 1
                  )
                } else if (event.key === 'Enter' && suggestionsOpen) {
                  const name = userOptions[activeSuggestionIndex]
                  if (!name) return
                  event.preventDefault()
                  setCurrentUser(name)
                  setSuggestionsOpen(false)
                  setActiveSuggestionIndex(-1)
                } else if (event.key === 'Escape') {
                  setSuggestionsOpen(false)
                  setActiveSuggestionIndex(-1)
                }
              }}
              onBlur={() => setSuggestionsOpen(false)}
            />
            {suggestionsOpen && userOptions.length > 0 && (
              <ul
                id="say-tool-speaker-options"
                role="listbox"
                className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-box border border-ai-border bg-base-100 p-1 shadow"
              >
                {userOptions.map((name, index) => (
                  <li
                    key={name}
                    id={`say-tool-speaker-option-${index}`}
                    role="option"
                    aria-selected={activeSuggestionIndex === index}
                    className={`cursor-pointer rounded px-2 py-1.5 text-sm ${
                      activeSuggestionIndex === index ? 'bg-base-200' : ''
                    }`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setCurrentUser(name)
                      setSuggestionsOpen(false)
                      setActiveSuggestionIndex(-1)
                    }}
                  >
                    {name}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <select
            className="select select-sm w-full"
            aria-label="引号样式"
            value={currentTag}
            onChange={(event) => setCurrentTag(event.target.value)}
          >
            {QUOTE_TAG_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <textarea
          className="textarea textarea-sm w-full"
          aria-label="台词内容"
          rows={4}
          value={talk}
          onChange={(e) => setTalk(e.target.value)}
          placeholder="输入台词内容"
        />
        <div className="-mt-2 text-right text-xs text-ai-muted">{talk.length} 字</div>

        {/* 组合结果预览 */}
        <div className="break-all rounded bg-ai-surface-muted p-4 text-sm text-ai-text-strong">
          {renderResult()}
        </div>

        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setAiOpen((value) => !value)}>
            <span className="mdi mdi-robot-outline" aria-hidden="true" />
            AI 台词
          </button>
          <button type="button" className="btn btn-sm" onClick={handleCopy}>
            复制
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleSend}>
            发送
          </button>
        </div>

        {/* AI 台词面板 */}
        {aiOpen && (
          <div className="space-y-2 rounded-md border border-ai-border bg-ai-surface-muted p-3">
            <input
              className="input input-sm w-full"
              aria-label="台词情境或语气"
              placeholder="情境或语气（可选，如：久别重逢、压低声线）"
              value={aiScene}
              onChange={(e) => setAiScene(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <select
                className="select select-sm w-24"
                aria-label="生成句数"
                value={aiCount}
                onChange={(event) => setAiCount(event.target.value === '3' ? 3 : 1)}
              >
                <option value={1}>1 句</option>
                <option value={3}>3 句</option>
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={streaming}
                onClick={() => void handleAIGenerate()}
              >
                {streaming ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <span className="mdi mdi-robot-outline" aria-hidden="true" />
                )}
                生成台词
              </button>
              {streaming && (
                <button type="button" className="btn btn-sm" onClick={cancel}>
                  取消
                </button>
              )}
              <span className="text-xs text-ai-muted">使用已配置的 AI 模型</span>
            </div>

            {/* 流式预览 */}
            {(streaming || streamText) && (
              <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded bg-ai-surface p-2 text-xs text-ai-muted">
                {streamText || '正在生成…'}
              </pre>
            )}

            {/* 候选台词：点击填入输入框 */}
            {aiLines.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ai-muted">候选台词（点击填入）</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      setTalk(aiLines.join('\n'))
                      message.success('已填入全部台词')
                    }}
                  >
                    全部填入
                  </button>
                </div>
                {aiLines.map((line, index) => (
                  <div
                    key={`${line}-${index}`}
                    className="cursor-pointer rounded bg-ai-surface px-2 py-1 text-sm hover:bg-base-200"
                    onClick={() => {
                      setTalk(line)
                      message.success('已填入台词')
                    }}
                  >
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 右侧：说话人管理 */}
      <div className="w-[320px] shrink-0 overflow-hidden border-l border-ai-border pl-4">
        <NameHandlePaneComponent
          speakers={speakerItems}
          onAddName={handleAddName}
          onDeleteName={handleDeleteName}
          onUseName={handleUseName}
          onRenameName={handleRenameName}
        />
      </div>
      <ModalDialog
        open={deleteTarget !== null}
        title="提示"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button type="button" className="btn btn-error btn-sm" onClick={confirmDeleteName}>
              删除
            </button>
          </>
        }
      >
        <p>确定删除该说话人吗？</p>
      </ModalDialog>
    </div>
  )
}
