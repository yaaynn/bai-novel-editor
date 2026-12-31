import { useEffect, useMemo, useState, type JSX } from 'react'
import { message } from '../../components/notifications'
import Icon from '@mdi/react'
import {
  mdiContentCopy,
  mdiDeleteOutline,
  mdiPlus,
  mdiRobotOutline,
  mdiSend,
  mdiStop
} from '@mdi/js'
import type { SystemPanelFormat, SystemPanelTemplate } from './system-panel-data'
import {
  builtinSystemPanelTemplates,
  cloneSystemPanelTemplate,
  parseSystemPanelAIResult,
  renderSystemPanel
} from './system-panel-data'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'
import { getActiveEditorContent, insertIntoActiveEditor } from '../../editor/active-editor'
import { useToolAIWriting } from '../useToolAIWriting'

interface SavedSystemPanelState {
  activeTemplateId: string
  format: SystemPanelFormat
  template: SystemPanelTemplate
  customTemplates: SystemPanelTemplate[]
  aiPrompt: string
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function loadState(): SavedSystemPanelState {
  const fallbackTemplate = cloneSystemPanelTemplate(builtinSystemPanelTemplates.status)
  const fallback: SavedSystemPanelState = {
    activeTemplateId: fallbackTemplate.id,
    format: 'markdown',
    template: fallbackTemplate,
    customTemplates: [],
    aiPrompt: ''
  }
  try {
    const raw = localStorage.getItem(LocalStorageKeys.SYSTEM_PANEL_TOOL_STATE)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<SavedSystemPanelState>
    if (
      !parsed.template ||
      typeof parsed.template.id !== 'string' ||
      typeof parsed.template.name !== 'string' ||
      !Array.isArray(parsed.template.fields)
    )
      return fallback
    const validFields = parsed.template.fields.every(
      (field) =>
        field &&
        typeof field.key === 'string' &&
        typeof field.label === 'string' &&
        typeof field.value === 'string'
    )
    if (!validFields) return fallback
    const customTemplates = Array.isArray(parsed.customTemplates)
      ? parsed.customTemplates.filter((item): item is SystemPanelTemplate =>
          Boolean(
            item &&
            typeof item.id === 'string' &&
            typeof item.name === 'string' &&
            Array.isArray(item.fields) &&
            item.fields.every(
              (field) =>
                field &&
                typeof field.key === 'string' &&
                typeof field.label === 'string' &&
                typeof field.value === 'string'
            )
          )
        )
      : []
    return {
      activeTemplateId:
        typeof parsed.activeTemplateId === 'string' ? parsed.activeTemplateId : parsed.template.id,
      format: parsed.format === 'text' || parsed.format === 'json' ? parsed.format : 'markdown',
      template: parsed.template as SystemPanelTemplate,
      customTemplates,
      aiPrompt: typeof parsed.aiPrompt === 'string' ? parsed.aiPrompt : ''
    }
  } catch {
    return fallback
  }
}

export const SystemPanelTool = (): JSX.Element => {
  const [initial] = useState(loadState)
  const [activeTemplateId, setActiveTemplateId] = useState(initial.activeTemplateId)
  const [template, setTemplate] = useState<SystemPanelTemplate>(initial.template)
  const [customTemplates, setCustomTemplates] = useState<SystemPanelTemplate[]>(
    initial.customTemplates
  )
  const [format, setFormat] = useState<SystemPanelFormat>(initial.format)
  const [aiPrompt, setAiPrompt] = useState(initial.aiPrompt)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { streaming, streamText, generate, cancel } = useToolAIWriting()

  useEffect(() => {
    try {
      localStorage.setItem(
        LocalStorageKeys.SYSTEM_PANEL_TOOL_STATE,
        JSON.stringify({ activeTemplateId, format, template, customTemplates, aiPrompt })
      )
    } catch {
      // 草稿持久化失败不影响当前编辑
    }
  }, [activeTemplateId, format, template, customTemplates, aiPrompt])

  const builtins = useMemo(
    () => Object.values(builtinSystemPanelTemplates).map((item) => cloneSystemPanelTemplate(item)),
    []
  )
  const templateOptions = [...builtins, ...customTemplates]
  const preview = useMemo(() => renderSystemPanel(template, format), [template, format])

  const handleTemplateChange = (templateId: string): void => {
    if (templateId === activeTemplateId) return
    const next = templateOptions.find((item) => item.id === templateId)
    if (!next) return
    setConfirmDelete(false)
    setActiveTemplateId(next.id)
    setTemplate(cloneSystemPanelTemplate(next))
    setFormat(next.format)
  }

  const updateTemplateName = (name: string): void => {
    setTemplate((prev) => ({ ...prev, name }))
  }

  const updateFieldValue = (key: string, value: string): void => {
    setTemplate((prev) => ({
      ...prev,
      fields: prev.fields.map((field) => (field.key === key ? { ...field, value } : field))
    }))
  }

  const updateFieldLabel = (key: string, label: string): void => {
    setTemplate((prev) => ({
      ...prev,
      fields: prev.fields.map((field) => (field.key === key ? { ...field, label } : field))
    }))
  }

  const addCustomField = (): void => {
    setTemplate((prev) => ({
      ...prev,
      category: 'custom',
      fields: [...prev.fields, { key: createId('field'), label: '新字段', value: '', kind: 'text' }]
    }))
  }

  const removeField = (key: string): void => {
    setTemplate((prev) => ({
      ...prev,
      fields: prev.fields.filter((field) => field.key !== key)
    }))
  }

  const saveCustomTemplate = (): void => {
    const name = template.name.trim()
    if (!name) {
      message.warning('请填写模板名称')
      return
    }
    const existingId = customTemplates.find((item) => item.id === activeTemplateId)?.id
    const saved: SystemPanelTemplate = {
      ...cloneSystemPanelTemplate(template),
      id: existingId ?? createId('custom'),
      name,
      category: 'custom',
      format,
      updatedAt: Date.now()
    }
    setCustomTemplates((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)])
    setActiveTemplateId(saved.id)
    setTemplate(saved)
    message.success('模板已保存')
  }

  const deleteCustomTemplate = (): void => {
    setCustomTemplates((prev) => prev.filter((item) => item.id !== activeTemplateId))
    const fallback = cloneSystemPanelTemplate(builtinSystemPanelTemplates.status)
    setActiveTemplateId(fallback.id)
    setTemplate(fallback)
    setConfirmDelete(false)
  }

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(preview)
      message.success('已复制到剪贴板')
    } catch {
      message.error('复制失败，请检查浏览器或系统权限')
    }
  }

  const handleInsert = (): void => {
    if (!insertIntoActiveEditor(preview)) {
      message.warning('当前没有可写入的章节，请先打开小说章节')
      return
    }
    message.success('已插入到当前章节')
  }

  const handleAIFill = async (): Promise<void> => {
    const requestTemplateId = template.id
    const activeContent = getActiveEditorContent()
    const systemPrompt =
      '你是小说系统面板生成助手。只返回纯 JSON，不要 Markdown，不要解释，不要编造未提供的事实。对象的键必须使用字段名或字段 key；缺少信息时返回空字符串。当前模板：' +
      JSON.stringify(template)
    const userPrompt =
      (aiPrompt.trim() ? `补充要求：${aiPrompt.trim()}\n` : '') +
      (activeContent ? `当前章节正文：\n${activeContent.slice(-4000)}\n` : '') +
      '请根据补充要求和当前章节填写系统面板。只返回字段键值 JSON。'
    await generate({
      systemPrompt,
      userPrompt,
      temperature: 0.7,
      maxTokens: 2048,
      onDone: (text) => {
        setTemplate((current) => {
          if (current.id !== requestTemplateId) return current
          const parsed = parseSystemPanelAIResult(text, current)
          if (parsed === current) {
            message.error('AI 未返回可解析的 JSON，原字段已保留')
            return current
          }
          message.success('AI 已填写面板字段')
          return parsed
        })
      },
      onError: (error) => message.error(error)
    })
  }

  const isCustom = customTemplates.some((item) => item.id === activeTemplateId)

  return (
    <div className='h-full min-h-0 overflow-auto bg-base-100 p-3'>
      <div className='grid min-h-full gap-3 xl:grid-cols-[220px_minmax(260px,1fr)_minmax(260px,1fr)]'>
        <div className='rounded-xl border border-base-300 bg-base-100 p-3'>
          <div className='mb-2 text-sm font-semibold text-base-content'>系统面板模板</div>
          <select
            aria-label='系统面板模板'
            className='select select-sm w-full'
            value={activeTemplateId}
            onChange={(event) => handleTemplateChange(event.target.value)}
          >
            {templateOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <div className='mt-3 space-y-2'>
            {builtins.map((item) => (
              <button
                key={item.id}
                type='button'
                className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition ${
                  activeTemplateId === item.id
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-base-300 text-base-content/70 hover:border-primary/30'
                }`}
                onClick={() => handleTemplateChange(item.id)}
              >
                {item.name}
              </button>
            ))}
            {customTemplates.map((item) => (
              <button
                key={item.id}
                type='button'
                className={`w-full truncate rounded-lg border px-3 py-2 text-left text-xs transition ${
                  activeTemplateId === item.id
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-base-300 text-base-content/70 hover:border-primary/30'
                }`}
                onClick={() => handleTemplateChange(item.id)}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>

        <div className='rounded-xl border border-base-300 bg-base-100 p-3'>
          <div className='mb-3 flex items-center gap-2'>
            <input
              aria-label='面板名称'
              className='input input-sm min-w-0 flex-1'
              value={template.name}
              onChange={(event) => updateTemplateName(event.target.value)}
              placeholder='面板名称'
            />
            {isCustom &&
              (confirmDelete ? (
                <div
                  role='group'
                  aria-label='删除当前自定义模板？'
                  className='flex items-center gap-1'
                >
                  <span className='text-xs'>删除当前自定义模板？</span>
                  <button
                    type='button'
                    className='btn btn-error btn-xs'
                    onClick={deleteCustomTemplate}
                  >
                    删除
                  </button>
                  <button
                    type='button'
                    className='btn btn-ghost btn-xs'
                    onClick={() => setConfirmDelete(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type='button'
                  className='btn btn-ghost btn-sm btn-square text-error'
                  aria-label='删除模板'
                  onClick={() => setConfirmDelete(true)}
                >
                  <Icon path={mdiDeleteOutline} size={0.7} aria-hidden />
                </button>
              ))}
          </div>

          <div className='mb-3 flex flex-wrap items-center gap-2'>
            <div className='join' role='radiogroup' aria-label='输出格式'>
              {(
                [
                  { value: 'markdown', label: 'Markdown' },
                  { value: 'text', label: '纯文本' },
                  { value: 'json', label: 'JSON' }
                ] as const
              ).map((option) => (
                <label key={option.value} className='join-item'>
                  <input
                    className='btn btn-xs'
                    type='radio'
                    name='system-panel-format'
                    aria-label={option.label}
                    checked={format === option.value}
                    onChange={() => setFormat(option.value)}
                  />
                </label>
              ))}
            </div>
            <button type='button' className='btn btn-sm' onClick={saveCustomTemplate}>
              保存模板
            </button>
          </div>

          <div className='space-y-2'>
            {template.fields.map((field) => (
              <div key={field.key} className='grid grid-cols-[92px_minmax(0,1fr)_24px] gap-1.5'>
                <input
                  aria-label='字段名称'
                  className='input input-sm w-full'
                  value={field.label}
                  onChange={(event) => updateFieldLabel(field.key, event.target.value)}
                />
                {field.kind === 'textarea' ? (
                  <textarea
                    aria-label={`${field.label || '字段'}内容`}
                    className='textarea textarea-sm field-sizing-content max-h-28 w-full'
                    rows={2}
                    value={field.value}
                    onChange={(event) => updateFieldValue(field.key, event.target.value)}
                  />
                ) : field.kind === 'number' ? (
                  <input
                    aria-label={`${field.label || '字段'}内容`}
                    type='number'
                    className='input input-sm w-full'
                    value={field.value}
                    onChange={(event) => updateFieldValue(field.key, event.target.value)}
                  />
                ) : (
                  <input
                    aria-label={`${field.label || '字段'}内容`}
                    className='input input-sm w-full'
                    value={field.value}
                    onChange={(event) => updateFieldValue(field.key, event.target.value)}
                  />
                )}
                <button
                  type='button'
                  className='btn btn-ghost btn-xs btn-square text-error'
                  aria-label={`删除${field.label || '字段'}`}
                  onClick={() => removeField(field.key)}
                >
                  <Icon path={mdiDeleteOutline} size={0.65} aria-hidden />
                </button>
              </div>
            ))}
            <button type='button' className='btn btn-outline btn-sm' onClick={addCustomField}>
              <Icon path={mdiPlus} size={0.7} aria-hidden />
              添加字段
            </button>
          </div>

          <div className='mt-3'>
            <textarea
              className='textarea textarea-sm field-sizing-content max-h-28 w-full'
              rows={2}
              value={aiPrompt}
              onChange={(event) => setAiPrompt(event.target.value)}
              placeholder='补充要求：例如主角为玄修，目标是突破筑基期，奖励一件下品灵器'
            />
            <div className='mt-2 flex justify-end gap-2'>
              {streaming ? (
                <button type='button' className='btn btn-error btn-sm' onClick={cancel}>
                  <Icon path={mdiStop} size={0.7} aria-hidden />
                  停止 AI
                </button>
              ) : (
                <button
                  type='button'
                  className='btn btn-primary btn-sm'
                  onClick={() => void handleAIFill()}
                >
                  <Icon path={mdiRobotOutline} size={0.7} aria-hidden />
                  AI 填写
                </button>
              )}
            </div>
            {streaming && streamText && (
              <div className='mt-2 max-h-20 overflow-auto rounded-md bg-base-200/50 p-2 text-[11px] text-base-content/50'>
                正在生成：{streamText.slice(-240)}
              </div>
            )}
          </div>
        </div>

        <div className='rounded-xl border border-base-300 bg-base-100 p-3'>
          <div className='mb-2 flex items-center justify-between'>
            <div className='text-sm font-semibold text-base-content'>预览</div>
            <div className='flex gap-1'>
              <button type='button' className='btn btn-sm' onClick={() => void handleCopy()}>
                <Icon path={mdiContentCopy} size={0.7} aria-hidden />
                复制
              </button>
              <button type='button' className='btn btn-primary btn-sm' onClick={handleInsert}>
                <Icon path={mdiSend} size={0.7} aria-hidden />
                插入正文
              </button>
            </div>
          </div>
          <pre className='max-h-[520px] min-h-[220px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-base-300 bg-base-200/40 p-3 text-xs leading-6 text-base-content'>
            {preview}
          </pre>
        </div>
      </div>
    </div>
  )
}
