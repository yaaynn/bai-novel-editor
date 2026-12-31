import { describe, expect, it } from 'vitest'
import {
  applyQuickPlotStreamEvent,
  buildQuickPlotRequest,
  consumeQuickPlotStreamEvent,
  resolveQuickPlotTarget,
  stopQuickPlotSession
} from '../../src/renderer/src/utils/quickPlot'

const settings = {
  profiles: [
    { id: 'p1', name: '甲', model: 'm1', enabledModels: ['m1', 'm2'], baseUrl: '', tier: 'free' },
    { id: 'p2', name: '乙', model: 'm3', enabledModels: ['m3'], baseUrl: '', tier: 'free' }
  ],
  defaults: { writing: 'p1' }
} as never

describe('快速剧情请求', () => {
  it('空配置与失效选择都能正确回退', () => {
    expect(resolveQuickPlotTarget(null, null, null)).toBeNull()
    expect(
      resolveQuickPlotTarget({ profiles: [], defaults: { writing: '' } } as never, null, null)
    ).toBeNull()
    expect(resolveQuickPlotTarget(settings, 'p2', 'm9')).toEqual({
      profile: settings.profiles[1],
      model: 'm3'
    })
    expect(resolveQuickPlotTarget(settings, 'missing', 'm2')).toEqual({
      profile: settings.profiles[0],
      model: 'm2'
    })
  })

  it('按上下文设置裁剪前后文、选区、引用块与大纲', () => {
    const request = buildQuickPlotRequest({
      requestId: 'r1',
      prompt: '张三推开庙门',
      profile: settings.profiles[0],
      model: 'm1',
      snapshot: { hasSelection: true, selectionText: '庙门', before: '甲乙丙丁', after: '戊己庚辛' },
      context: {
        beforeLength: 2,
        afterLength: 2,
        historyLimit: 0,
        includeChapterTitle: true,
        includeSelection: true
      },
      temperature: 0.8,
      maxTokens: 2048,
      referenceBlock: '【参考资料】\n张三（人物）',
      memory: '克制描写',
      chapterTitle: '第一章',
      chapterId: 'c1',
      novelPath: '/novel',
      workspacePath: '/workspace',
      outlineContext: '总大纲',
      useOutline: false,
      useRelations: true
    })
    expect(request.messages).toEqual([
      { role: 'user', content: '张三推开庙门\n\n【参考资料】\n张三（人物）' }
    ])
    expect(request).toMatchObject({
      selection: '庙门',
      before: '丙丁',
      after: '戊己',
      chapterTitle: '第一章',
      profileId: 'p1',
      model: 'm1',
      agentMode: false,
      mode: 'free',
      memory: '克制描写',
      includeRelations: true,
      chapterId: 'c1'
    })
    expect(request.outline).toBeUndefined()
  })

  it('忽略非当前请求的流事件并正确归并文本', () => {
    const initial = { text: '', status: 'streaming' as const }
    expect(
      applyQuickPlotStreamEvent(initial, { requestId: 'other', type: 'delta', delta: '错' }, 'r1')
    ).toBe(initial)
    const added = applyQuickPlotStreamEvent(
      initial,
      { requestId: 'r1', type: 'delta', delta: '风起' },
      'r1'
    )
    expect(added).toEqual({ text: '风起', status: 'streaming' })
    expect(
      applyQuickPlotStreamEvent(added, { requestId: 'r1', type: 'done', text: '风起，云涌' }, 'r1')
    ).toEqual({ text: '风起，云涌', status: 'done' })
    expect(
      applyQuickPlotStreamEvent(added, { requestId: 'r1', type: 'error', error: '网络错误' }, 'r1')
    ).toEqual({ text: '风起', status: 'error', error: '网络错误' })
  })

  it('点击停止后保留半截草稿并结束生成状态', () => {
    const session = {
      requestId: 'r1',
      state: { text: '风起', status: 'streaming' as const }
    }
    expect(stopQuickPlotSession(session)).toEqual({
      requestId: null,
      state: { text: '风起', status: 'stopped' }
    })
  })

  it('并发流的终止事件不会清空当前活动请求', () => {
    const session = {
      requestId: 'r1',
      state: { text: '风起', status: 'streaming' as const }
    }
    const foreign = consumeQuickPlotStreamEvent(session, {
      requestId: 'panel-stream',
      type: 'done',
      text: '另一路回复'
    })
    expect(foreign).toBe(session)
    const stopped = consumeQuickPlotStreamEvent(session, {
      requestId: 'r1',
      type: 'stopped'
    })
    expect(stopped).toEqual({
      requestId: null,
      state: { text: '风起', status: 'stopped' }
    })
  })
})
