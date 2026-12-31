# AI 行内提示逐词接受实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 为行内 AI 续写增加跨平台逐词接受快捷键，同时保留 Tab 全量接受和 Esc 忽略。

**架构：** 在现有 CodeMirror 扩展中解析并消费建议的下一个词段，再把未接受部分继续作为 ghost text 显示。以短 helper 测试词段边界和平台按键映射，并更新两处操作提示。

**技术栈：** TypeScript、CodeMirror 6、`Intl.Segmenter`、Vitest。

**规格：** [AI 行内提示逐词接受设计](../specs/2027-01-01-ai-inline-hint-word-acceptance-design.md)

## 全局约束

- macOS 使用 `Option+→`；Windows/Linux 使用 `Ctrl+→`。
- `Tab` 全量接受、`Esc` 忽略；无建议时快捷键继续交给 CodeMirror 默认处理。
- 只改行内提示的接受交互，不改生成、保存和取消逻辑。

## 审查重点（Review Focus）

- 中文词后紧跟标点：一次接受一个词并附带紧邻标点，不能遗漏或重复；由 `splitsChineseWordAndPunctuation` 覆盖。
- 英文词前有空格：接受后空格不丢失，剩余建议不会多出空格；由 `splitsEnglishWordWithLeadingSpace` 覆盖。
- 建议只有标点或符号：按键仍能推进而非卡住；由 `splitsSymbolOnlyHintByGrapheme` 覆盖。
- 不同桌面平台：映射到对应系统快捷键；由 `mapsWordAcceptanceShortcutByPlatform` 覆盖。

---

### 任务 1：逐词接受行内建议

**文件：**
- 修改：`src/renderer/src/editor/ai-inline-hint.ts`
- 修改：`src/renderer/src/components/NovelEditor.tsx`
- 测试：`tests/unit/aiInlineHint.test.ts`

- [x] **步骤 1：编写失败的测试**

在 `tests/unit/aiInlineHint.test.ts` 中添加以下四个行为测试：

```ts
it('splitsChineseWordAndPunctuation', () => {
  expect(splitNextHintWord('你好，世界')).toEqual({ accepted: '你好，', remainder: '世界' })
})
it('splitsEnglishWordWithLeadingSpace', () => {
  expect(splitNextHintWord(' Next chapter')).toEqual({ accepted: ' Next', remainder: ' chapter' })
})
it('splitsSymbolOnlyHintByGrapheme', () => {
  expect(splitNextHintWord('……')).toEqual({ accepted: '…', remainder: '…' })
})
it('mapsWordAcceptanceShortcutByPlatform', () => {
  expect(getAIHintPartialAcceptKey('MacIntel')).toBe('Alt-ArrowRight')
  expect(getAIHintPartialAcceptKey('Win32')).toBe('Ctrl-ArrowRight')
})
```

- [x] **步骤 2：运行测试验证失败**

运行：`npx vitest run tests/unit/aiInlineHint.test.ts`
预期：FAIL，因为行内提示模块尚未导出 `splitNextHintWord` 与 `getAIHintPartialAcceptKey`。

- [x] **步骤 3：实现最少逻辑**

在 `src/renderer/src/editor/ai-inline-hint.ts` 导出 `splitNextHintWord(text: string): { accepted: string; remainder: string }` 和 `getAIHintPartialAcceptKey(platform: string): 'Alt-ArrowRight' | 'Ctrl-ArrowRight'`。使用中文 `Intl.Segmenter` 选取首个词段、前置空格和相邻标点；若无词段则按 grapheme 前进一段。扩展将部分文本插入编辑器并把余文留在 ghost text 中。

在 `NovelEditor.tsx` 和 `AIHintWidget` 中说明平台部分接受快捷键，同时保留 Tab/Esc 提示。

- [x] **步骤 4：运行测试验证通过**

运行：`npx vitest run tests/unit/aiInlineHint.test.ts`
预期：所有逐词拆分及平台映射测试通过。

- [x] **步骤 5：运行项目验证**

运行：`npm run typecheck && npm test`
预期：类型检查通过，单元测试全部通过。

- [x] **步骤 6：Commit**

```bash
git add tests/unit/aiInlineHint.test.ts src/renderer/src/editor/ai-inline-hint.ts src/renderer/src/components/NovelEditor.tsx docs/superpowers/specs/2027-01-01-ai-inline-hint-word-acceptance-design.md docs/superpowers/plans/2027-01-01-ai-inline-hint-word-acceptance.md
git commit -m "feat: accept AI inline hints by word"
```
