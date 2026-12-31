export type SystemPanelFormat = 'markdown' | 'text' | 'json'

export type SystemPanelFieldKind = 'text' | 'number' | 'list' | 'textarea'

export interface SystemPanelField {
  key: string
  label: string
  value: string
  kind: SystemPanelFieldKind
}

export interface SystemPanelTemplate {
  id: string
  name: string
  category: 'status' | 'combat' | 'quest' | 'custom'
  fields: SystemPanelField[]
  format: SystemPanelFormat
  updatedAt: number
}

function createFields(items: Array<[string, string, SystemPanelFieldKind]>): SystemPanelField[] {
  return items.map(([key, label, kind]) => ({ key, label, kind, value: '' }))
}

export const builtinSystemPanelTemplates: Record<
  'status' | 'combat' | 'quest' | 'custom',
  SystemPanelTemplate
> = {
  status: {
    id: 'builtin-status',
    name: '角色状态',
    category: 'status',
    format: 'markdown',
    updatedAt: 0,
    fields: createFields([
      ['level', '等级', 'number'],
      ['title', '称号', 'text'],
      ['attributes', '属性', 'list'],
      ['skills', '技能', 'list'],
      ['inventory', '背包', 'list'],
      ['quests', '任务', 'list']
    ])
  },
  combat: {
    id: 'builtin-combat',
    name: '战斗面板',
    category: 'combat',
    format: 'markdown',
    updatedAt: 0,
    fields: createFields([
      ['hp', '生命值', 'text'],
      ['mp', '能量值', 'text'],
      ['state', '状态', 'list'],
      ['buff', 'BUFF', 'list'],
      ['debuff', 'DEBUFF', 'list'],
      ['record', '战斗记录', 'textarea']
    ])
  },
  quest: {
    id: 'builtin-quest',
    name: '任务与奖励',
    category: 'quest',
    format: 'markdown',
    updatedAt: 0,
    fields: createFields([
      ['name', '任务名称', 'text'],
      ['objective', '任务目标', 'textarea'],
      ['progress', '完成进度', 'text'],
      ['rewards', '奖励', 'list'],
      ['penalty', '失败惩罚', 'text']
    ])
  },
  custom: {
    id: 'builtin-custom',
    name: '自定义面板',
    category: 'custom',
    format: 'markdown',
    updatedAt: 0,
    fields: []
  }
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

export function renderSystemPanel(
  template: SystemPanelTemplate,
  format: SystemPanelFormat
): string {
  const fields = template.fields.filter((field) => field.label.trim())
  if (format === 'json') {
    const result: Record<string, string> = {}
    fields.forEach((field) => {
      result[field.key] = field.value
    })
    return JSON.stringify(result, null, 2)
  }
  if (format === 'text') {
    return fields
      .map((field) => `${field.label.trim()}：${field.value || ''}`)
      .join('\n')
  }
  const lines = [
    `## ${template.name || '系统面板'}`,
    '',
    '| 项目 | 内容 |',
    '| --- | --- |',
    ...fields.map(
      (field) => `| ${escapeMarkdownCell(field.label)} | ${escapeMarkdownCell(field.value)} |`
    )
  ]
  return lines.join('\n')
}

export function parseSystemPanelAIResult(
  text: string,
  template: SystemPanelTemplate
): SystemPanelTemplate {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  try {
    const parsed = JSON.parse(cleaned) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return template
    const values = parsed as Record<string, unknown>
    return {
      ...template,
      fields: template.fields.map((field) => {
        const candidates = [field.label, field.key]
        for (const candidate of candidates) {
          const value = values[candidate]
          if (typeof value === 'string') return { ...field, value }
          if (typeof value === 'number') return { ...field, value: String(value) }
        }
        return field
      })
    }
  } catch {
    return template
  }
}

export function cloneSystemPanelTemplate(
  template: SystemPanelTemplate
): SystemPanelTemplate {
  return {
    ...template,
    fields: template.fields.map((field) => ({ ...field }))
  }
}
