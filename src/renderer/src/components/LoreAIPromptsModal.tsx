import { useEffect, useState, type JSX } from 'react'
import Icon from '@mdi/react'
import { mdiContentCopy } from '@mdi/js'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import {
  LORE_AI_PROMPT_MAX_LENGTH,
  LORE_AI_TASK_LABELS,
  type LoreAIPromptTask,
  type LoreAIPromptVersion,
  type LoreAISettings,
  type LoreAITask
} from '../../../utils/lore-ai'

interface LoreAIPromptsModalProps {
  open: boolean
  /** 当前设置：提示词版本随设置一起保存在用户数据目录 */
  settings: LoreAISettings
  onClose: () => void
  /** 设置变更后回传最新设置 */
  onChanged: (settings: LoreAISettings) => void
}

/** 编辑中的提示词草稿；id 为空表示尚未保存的新版本 */
interface PromptDraft {
  id?: string
  name: string
  content: string
  /** 内置版本只读 */
  builtIn: boolean
}

/** 读取指定任务的提示词集合 */
function getTaskPrompt(settings: LoreAISettings, task: LoreAITask): LoreAIPromptTask {
  return settings.prompts[task]
}

/** 在版本列表中按 id 查找 */
function findVersion(prompt: LoreAIPromptTask, versionId: string): LoreAIPromptVersion | undefined {
  return prompt.versions.find((version) => version.id === versionId)
}

/**
 * 提示词版本管理：章节提取与设定补全分别维护自己的版本。
 * 内置版本只读，用户可复制为新版本后编辑、保存、删除或设为默认。
 */
export const LoreAIPromptsModal = ({
  open,
  settings,
  onClose,
  onChanged
}: LoreAIPromptsModalProps): JSX.Element => {
  const [task, setTask] = useState<LoreAITask>('extract')
  // 当前版本下拉框选中的版本；空字符串表示尚未保存的新版本
  const [selectedId, setSelectedId] = useState('')
  const [draft, setDraft] = useState<PromptDraft>({ name: '', content: '', builtIn: true })
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  /** 载入某个版本到编辑区 */
  const loadVersion = (version: LoreAIPromptVersion): void => {
    setSelectedId(version.id)
    setDraft({
      // 内置版本不生成 id，避免保存时被当成自定义版本
      id: version.builtIn ? undefined : version.id,
      name: version.name,
      content: version.content,
      builtIn: version.builtIn
    })
  }

  /** 载入指定任务的默认版本 */
  const loadDefaultVersion = (source: LoreAISettings, targetTask: LoreAITask): void => {
    const prompt = getTaskPrompt(source, targetTask)
    const version = findVersion(prompt, prompt.defaultId) ?? prompt.versions[0]
    if (version) loadVersion(version)
  }

  // 每次打开时回到章节提取任务，并载入它当前使用的版本
  useEffect(() => {
    if (!open) return
    setTask('extract')
    loadDefaultVersion(settings, 'extract')
  }, [open])

  /** 切换任务时载入该任务的默认版本 */
  const handleTaskChange = (key: string): void => {
    const nextTask = key as LoreAITask
    setTask(nextTask)
    loadDefaultVersion(settings, nextTask)
  }

  /** 切换版本下拉框 */
  const handleVersionChange = (versionId: string): void => {
    const version = findVersion(getTaskPrompt(settings, task), versionId)
    if (version) loadVersion(version)
  }

  /** 复制当前内容为新版本草稿：内置版本也能以此方式修改 */
  const handleCopy = (): void => {
    const prompt = getTaskPrompt(settings, task)
    const customCount = prompt.versions.filter((version) => !version.builtIn).length
    setSelectedId('')
    setDraft({
      name: draft.builtIn ? `自定义版本 ${customCount + 1}` : `${draft.name} 副本`,
      content: draft.content,
      builtIn: false
    })
  }

  /** 保存当前草稿（新增或更新自定义版本） */
  const handleSave = async (): Promise<void> => {
    if (!draft.content.trim()) {
      message.warning('提示词内容不能为空')
      return
    }

    const beforeIds = new Set(getTaskPrompt(settings, task).versions.map((version) => version.id))
    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'save-prompt',
        task,
        prompt: {
          id: draft.id,
          name: draft.name,
          content: draft.content
        }
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '保存提示词失败')
        return
      }

      const nextPrompt = getTaskPrompt(result.settings, task)
      // 新增时通过 id 差集找到刚保存的版本，更新时直接按 id 查找
      const saved = draft.id
        ? findVersion(nextPrompt, draft.id)
        : nextPrompt.versions
            .filter((version) => !beforeIds.has(version.id))
            .sort((left, right) => right.updatedAt - left.updatedAt)[0]

      onChanged(result.settings)
      if (saved) loadVersion(saved)
      message.success('提示词已保存')
    } finally {
      setSaving(false)
    }
  }

  /** 把选中的版本设为该任务的默认提示词 */
  const handleSetDefault = async (): Promise<void> => {
    if (!selectedId) {
      message.warning('请先选择一个已保存的版本')
      return
    }

    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'set-default-prompt',
        task,
        versionId: selectedId
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '设置默认提示词失败')
        return
      }
      onChanged(result.settings)
      message.success('已设为默认提示词')
    } finally {
      setSaving(false)
    }
  }

  /** 删除当前自定义版本；内置版本由主进程拒绝 */
  const handleDelete = async (): Promise<void> => {
    if (!draft.id) return

    setSaving(true)
    try {
      const result = await window.api.updateLoreAISettings({
        type: 'delete-prompt',
        task,
        versionId: draft.id
      })
      if (!result.success || !result.settings) {
        message.error(result.error || '删除提示词失败')
        return
      }
      onChanged(result.settings)
      // 删除后载入回退后的默认版本
      loadDefaultVersion(result.settings, task)
      message.success('提示词版本已删除')
    } finally {
      setSaving(false)
    }
  }

  const taskPrompt = getTaskPrompt(settings, task)
  const isDefault = Boolean(selectedId) && taskPrompt.defaultId === selectedId

  return (
    <ModalDialog
      open={open}
      width={760}
      title='AI 提示词'
      onClose={onClose}
      footer={
        <div className='flex w-full justify-end gap-2'>
          <button type='button' className='btn btn-sm' onClick={onClose}>关闭</button>
          <button
            type='button'
            className='btn btn-primary btn-sm'
            onClick={() => void handleSave()}
            disabled={saving || draft.builtIn || !draft.content.trim()}
          >
            {saving && <span className='loading loading-spinner loading-xs' />}
            保存版本
          </button>
        </div>
      }
    >
      <div className='space-y-3'>
        <div role='tablist' className='tabs tabs-bordered'>
          {(Object.keys(LORE_AI_TASK_LABELS) as LoreAITask[]).map((item) => (
            <button
              key={item}
              type='button'
              role='tab'
              aria-selected={task === item}
              className={`tab ${task === item ? 'tab-active' : ''}`}
              onClick={() => handleTaskChange(item)}
            >
              {LORE_AI_TASK_LABELS[item]}
            </button>
          ))}
        </div>

        {/* 版本选择与操作 */}
        <div className='flex flex-wrap items-center gap-2'>
          <select
            aria-label='提示词版本'
            className='select select-sm min-w-[220px] flex-1'
            value={selectedId}
            onChange={(event) => handleVersionChange(event.target.value)}
          >
            {taskPrompt.versions.map((version) => (
              <option key={version.id} value={version.id}>
                {version.builtIn ? `${version.name}（内置）` : version.name}
              </option>
            ))}
            {!selectedId && <option value='' disabled>未保存的新版本</option>}
          </select>
          {isDefault && <span className='badge badge-success badge-sm'>当前默认</span>}
          <button type='button' className='btn btn-sm' onClick={handleCopy} disabled={!draft.content.trim()}>
            <Icon path={mdiContentCopy} size={0.65} aria-hidden />
            复制为新版本
          </button>
          <button type='button' className='btn btn-sm' onClick={() => void handleSetDefault()} disabled={!selectedId || isDefault || saving}>
            设为默认
          </button>
          <button type='button' className='btn btn-error btn-outline btn-sm' disabled={!draft.id || draft.builtIn || saving} onClick={() => setConfirmDelete(true)}>
            删除
          </button>
        </div>

        {/* 版本名称与内容 */}
        <input
          className='input input-sm w-full'
          aria-label='提示词名称'
          placeholder='版本名称'
          value={draft.name}
          disabled={draft.builtIn}
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, name: event.target.value }))
          }
        />
        <textarea
          className='textarea textarea-sm w-full'
          aria-label='提示词内容'
          rows={13}
          maxLength={LORE_AI_PROMPT_MAX_LENGTH}
          disabled={draft.builtIn}
          placeholder='系统提示词：描述任务要求与输出格式'
          value={draft.content}
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, content: event.target.value }))
          }
        />
        <div className='text-right text-xs text-base-content/60'>{draft.content.length} / {LORE_AI_PROMPT_MAX_LENGTH}</div>

        <div className='text-xs leading-4 text-ai-muted'>
          {draft.builtIn
            ? '内置版本随应用更新，只读；点击“复制为新版本”后即可修改。'
            : '提示词在下次 AI 调用时生效；“设为默认”决定该任务实际使用的版本。'}
        </div>
      </div>
      <ModalDialog
        open={confirmDelete}
        title='删除提示词'
        onClose={() => setConfirmDelete(false)}
        footer={
          <div className='flex justify-end gap-2'>
            <button type='button' className='btn btn-sm' onClick={() => setConfirmDelete(false)}>取消</button>
            <button
              type='button'
              className='btn btn-error btn-sm'
              disabled={saving}
              onClick={() => {
                setConfirmDelete(false)
                void handleDelete()
              }}
            >删除</button>
          </div>
        }
      >
        <div>删除这个提示词版本？</div>
        <div className='mt-1 text-sm text-base-content/60'>删除后默认版本若是它会回退到内置版本。</div>
      </ModalDialog>
    </ModalDialog>
  )
}
