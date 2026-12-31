import { useMemo, useState, type JSX } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import { useLore } from '../providers/LoreProvider'
import { createLoreEntity, type LoreEntity } from '../../../utils/lore'
import { checkLoreConflicts, normalizeLoreTerm } from '../utils/loreConflicts'
import { LoreAISettingsPanel } from './LoreAISettingsPanel'
import {
  LORE_AI_MAX_TEXT_LENGTH,
  type LoreAICandidate,
  type LoreAISettings
} from '../../../utils/lore-ai'

/** 界面中的审核候选：在 AI 结果上补充选中状态与别名输入文本 */
interface ReviewCandidate extends LoreAICandidate {
  id: string
  selected: boolean
  aliasesText: string
}

interface LoreExtractModalProps {
  chapterTitle: string
  content: string
  onClose: () => void
}

/** 生成审核候选项的本地 ID */
function createReviewId(): string {
  return `review_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
}

/** 把界面上的别名文本拆成数组，支持顿号与中英文逗号 */
function parseAliasText(text: string): string[] {
  return text
    .split(/[、,，]/)
    .map((alias) => alias.trim())
    .filter(Boolean)
}

/** AI 设定提取：配置服务、提取候选、人工审核后导入设定库 */
export const LoreExtractModal = ({
  chapterTitle,
  content,
  onClose
}: LoreExtractModalProps): JSX.Element => {
  const { lore, updateLore } = useLore()

  // AI 服务设置：具体配置由共用面板负责，这里只保存最新结果用于启用提取按钮
  const [settings, setSettings] = useState<LoreAISettings | null>(null)

  // 当前提取任务的默认配置；未选择时回退第一套（与主进程一致），本地服务可以没有密钥
  const activeProfile = settings
    ? (settings.profiles.find((profile) => profile.id === settings.defaults.extract) ??
      settings.profiles[0])
    : undefined
  const configured = Boolean(activeProfile)

  // 提取与候选
  const [extracting, setExtracting] = useState(false)
  const [candidates, setCandidates] = useState<ReviewCandidate[]>([])
  const [hasExtracted, setHasExtracted] = useState(false)

  // 实时冲突检查：候选被编辑后提示立即更新（别名以输入框文本为准）
  const conflictMap = useMemo(
    () =>
      checkLoreConflicts(
        candidates.map((candidate) => ({
          name: candidate.name,
          aliases: parseAliasText(candidate.aliasesText)
        })),
        lore.entities
      ),
    [candidates, lore.entities]
  )

  /** 调用 AI 提取章节中的设定候选 */
  const handleExtract = async (): Promise<void> => {
    if (!configured) {
      message.warning('请先在 AI 配置中添加一个服务')
      return
    }
    if (!content.trim()) {
      message.warning('当前章节没有内容')
      return
    }

    setExtracting(true)
    setCandidates([])
    setHasExtracted(false)
    try {
      const result = await window.api.extractLoreWithAI({
        text: content,
        existingNames: lore.entities.map((entity) => entity.name)
      })
      if (!result.success) {
        message.error(result.error || 'AI 提取失败')
        return
      }

      const list = (result.candidates ?? []).map((candidate) => ({
        ...candidate,
        id: createReviewId(),
        selected: true,
        // AI 无法判断类型时默认使用第一个类型
        typeKey:
          lore.types.find((type) => type.key === candidate.typeKey)?.key ??
          lore.types[0]?.key ??
          'character',
        aliasesText: candidate.aliases.join('、')
      }))
      // 存在冲突的候选默认不勾选，避免直接导入重复名称/别名
      const initialConflicts = checkLoreConflicts(list, lore.entities)
      setCandidates(
        list.map((candidate, index) => ({
          ...candidate,
          selected: (initialConflicts[index] ?? []).length === 0
        }))
      )
      setHasExtracted(true)
      if (list.length === 0) {
        message.info('没有提取到新的设定')
      }
    } finally {
      setExtracting(false)
    }
  }

  /** 修改单个候选 */
  const updateCandidate = (id: string, patch: Partial<ReviewCandidate>): void => {
    setCandidates((prev) =>
      prev.map((candidate) => (candidate.id === id ? { ...candidate, ...patch } : candidate))
    )
  }

  /** 全选/取消全选 */
  const toggleAll = (checked: boolean): void => {
    setCandidates((prev) => prev.map((candidate) => ({ ...candidate, selected: checked })))
  }

  /** 把审核通过的候选写入设定库 */
  const handleImport = (): void => {
    const selected = candidates.filter((candidate) => candidate.selected && candidate.name.trim())
    if (selected.length === 0) {
      message.warning('请至少选择一条设定')
      return
    }

    // 名称与词条索引：已有设定 + 本次已导入的候选，保证批次内也不重复
    const usedNames = new Set(
      lore.entities.map((entity) => normalizeLoreTerm(entity.name)).filter(Boolean)
    )
    const usedTerms = new Set<string>()
    for (const entity of lore.entities) {
      const nameKey = normalizeLoreTerm(entity.name)
      if (nameKey) usedTerms.add(nameKey)
      for (const alias of entity.aliases) {
        const aliasKey = normalizeLoreTerm(alias)
        if (aliasKey) usedTerms.add(aliasKey)
      }
    }

    const newEntities: LoreEntity[] = []
    let skippedNames = 0
    let ignoredAliases = 0

    for (const candidate of selected) {
      const nameKey = normalizeLoreTerm(candidate.name)
      if (!nameKey) continue
      // 名称已被占用时跳过整条候选（通常是用户手动修改成了已有名称）
      if (usedNames.has(nameKey)) {
        skippedNames += 1
        continue
      }

      const type = lore.types.find((item) => item.key === candidate.typeKey) ?? lore.types[0]
      if (!type) continue

      // 别名清洗：忽略与自身名称、已有设定或本批次词条重复的别名
      const aliases: string[] = []
      for (const alias of parseAliasText(candidate.aliasesText)) {
        const aliasKey = normalizeLoreTerm(alias)
        if (!aliasKey) continue
        if (aliasKey === nameKey || usedTerms.has(aliasKey)) {
          ignoredAliases += 1
          continue
        }
        usedTerms.add(aliasKey)
        aliases.push(alias)
      }

      usedNames.add(nameKey)
      usedTerms.add(nameKey)

      const entity = createLoreEntity(type, candidate.name.trim())
      newEntities.push({
        ...entity,
        aliases,
        summary: candidate.summary.trim(),
        description: candidate.description.trim()
      })
    }

    if (newEntities.length === 0) {
      message.warning('选中的设定都已存在，没有可导入的内容')
      return
    }

    updateLore((prev) => ({
      ...prev,
      entities: [...newEntities, ...prev.entities]
    }))

    // 汇总提示：导入数量 + 跳过项 + 被忽略的重复别名
    const summary = [`已导入 ${newEntities.length} 条设定`]
    if (skippedNames > 0) summary.push(`跳过 ${skippedNames} 条重复项`)
    if (ignoredAliases > 0) summary.push(`忽略 ${ignoredAliases} 个重复别名`)
    message.success(summary.join('，'))
    onClose()
  }

  const selectedCount = candidates.filter((candidate) => candidate.selected).length
  const willTruncate = content.length > LORE_AI_MAX_TEXT_LENGTH

  return (
    <ModalDialog
      open
      width={780}
      title="AI 提取设定"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={candidates.length === 0 || extracting}
            onClick={handleImport}
          >
            导入选中（{selectedCount}）
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* AI 服务设置：与补全弹窗共用同一配置 */}
        <LoreAISettingsPanel task="extract" onSettingsChange={setSettings} />

        {/* 提取操作 */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm text-ai-text-strong">
              章节：{chapterTitle}（{content.length} 字）
            </div>
            <div className="text-xs text-ai-muted">
              {willTruncate
                ? `章节较长，本次仅提取前 ${LORE_AI_MAX_TEXT_LENGTH} 字`
                : '提取结果会先进入候选列表，确认后才写入设定库'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleExtract()}
            disabled={!configured || extracting || !content.trim()}
          >
            {extracting ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <span className="mdi mdi-lightning-bolt" aria-hidden="true" />
            )}
            开始提取
          </button>
        </div>
        {!configured && <div className="text-xs text-orange-500">请先添加并保存 AI 服务配置</div>}

        {/* 候选列表 */}
        {extracting ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8">
            <span className="loading loading-spinner loading-md" />
            <div className="text-xs text-ai-muted">正在分析章节，请稍候…</div>
          </div>
        ) : candidates.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-ai-text-strong">
                提取候选（{candidates.length}）
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={candidates.length > 0 && selectedCount === candidates.length}
                  ref={(element) => {
                    if (element)
                      element.indeterminate = selectedCount > 0 && selectedCount < candidates.length
                  }}
                  onChange={(event) => toggleAll(event.target.checked)}
                />
                全选
              </label>
            </div>
            <div className="max-h-[320px] space-y-2 overflow-auto pr-1">
              {candidates.map((candidate, index) => (
                <div key={candidate.id} className="rounded-md border border-ai-border p-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      aria-label={`选择设定：${candidate.name}`}
                      checked={candidate.selected}
                      onChange={(event) =>
                        updateCandidate(candidate.id, { selected: event.target.checked })
                      }
                    />
                    <input
                      className="input input-sm flex-1"
                      aria-label="设定名称"
                      value={candidate.name}
                      onChange={(event) =>
                        updateCandidate(candidate.id, { name: event.target.value })
                      }
                    />
                    <select
                      className="select select-sm w-28 shrink-0"
                      aria-label="设定类型"
                      value={candidate.typeKey}
                      onChange={(event) =>
                        updateCandidate(candidate.id, { typeKey: event.target.value })
                      }
                    >
                      {lore.types.map((type) => (
                        <option key={type.key} value={type.key}>
                          {type.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 pl-6">
                    <input
                      className="input input-sm w-full"
                      placeholder="别名，用顿号或逗号分隔"
                      value={candidate.aliasesText}
                      onChange={(event) =>
                        updateCandidate(candidate.id, {
                          aliasesText: event.target.value
                        })
                      }
                    />
                    <input
                      className="input input-sm w-full"
                      placeholder="一句话简介"
                      value={candidate.summary}
                      onChange={(event) =>
                        updateCandidate(candidate.id, { summary: event.target.value })
                      }
                    />
                  </div>
                  {/* 冲突提示：默认不勾选此类候选，修改名称/别名后提示会实时更新 */}
                  {(conflictMap[index]?.length ?? 0) > 0 && (
                    <div className="mt-1.5 space-y-0.5 pl-6">
                      {(conflictMap[index] ?? []).map((conflict) => (
                        <div
                          key={conflict.message}
                          className="flex items-start gap-1 text-xs text-warning"
                        >
                          <span
                            className="mdi mdi-alert-circle mt-0.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{conflict.message}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {candidate.description && (
                    <div className="mt-1 line-clamp-2 pl-6 text-xs text-ai-muted">
                      {candidate.description}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : hasExtracted ? (
          <div className="rounded-md border border-dashed border-ai-border py-6 text-center text-sm text-ai-muted">
            没有提取到新的设定
          </div>
        ) : (
          <div className="rounded-md bg-ai-surface-muted px-3 py-6 text-center text-xs text-ai-muted">
            配置服务后点击“开始提取”，AI 会分析本章内容并给出设定候选
          </div>
        )}
      </div>
    </ModalDialog>
  )
}
