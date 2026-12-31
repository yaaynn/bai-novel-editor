import { describe, expect, it } from 'vitest'
import {
  builtinSystemPanelTemplates,
  parseSystemPanelAIResult,
  renderSystemPanel
} from '../../src/renderer/src/tools/SystemPanelTool/system-panel-data'

describe('系统面板模板', () => {
  const template = {
    ...builtinSystemPanelTemplates.status,
    fields: builtinSystemPanelTemplates.status.fields.map((field) =>
      field.key === 'level' ? { ...field, value: '12' } : field
    )
  }

  it('Markdown 格式包含字段表格', () => {
    expect(renderSystemPanel(template, 'markdown')).toContain('| 等级 | 12 |')
  })

  it('纯文本格式包含等级和值', () => {
    expect(renderSystemPanel(template, 'text')).toContain('等级：12')
  })

  it('JSON 格式可解析为字段键值对象', () => {
    expect(JSON.parse(renderSystemPanel(template, 'json'))).toHaveProperty('level', '12')
  })

  it('标签重复时 JSON 仍按稳定字段 key 保留', () => {
    const duplicateLabels = {
      ...template,
      fields: [
        { ...template.fields[0], label: '数值', value: '12' },
        { ...template.fields[1], label: '数值', value: '剑客' }
      ]
    }
    const result = JSON.parse(renderSystemPanel(duplicateLabels, 'json'))
    expect(result).toEqual({ level: '12', title: '剑客' })
  })

  it('AI JSON 会覆盖对应字段且保留其余字段', () => {
    const result = parseSystemPanelAIResult('{"等级":"LV.20"}', template)
    expect(result.fields.find((field) => field.key === 'level')?.value).toBe('LV.20')
  })

  it('AI 返回非法 JSON 时保留原模板', () => {
    expect(parseSystemPanelAIResult('not json', template)).toEqual(template)
  })
})
