# 章节编号设置实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在小说设置中提供章节编号范围与格式，创建章节时统一生成连续标题。

**架构：** 在现有 `.chapter` 元数据中新增可选 `chapterNumbering` 字段，新增纯编号工具函数，小说设置负责保存配置，三个新建章节入口共享同一标题生成逻辑。

**技术栈：** React 19、TypeScript、Ant Design、Vitest。

**规格：** [章节编号设置设计](/Users/will/Coding/novel-editor/docs/superpowers/specs/2026-12-31-chapter-numbering-design.md)

## 全局约束

- 编号范围支持全书连续或每卷从1开始。
- 数字格式支持阿拉伯数字、简体中文、大写中文、罗马数字与自定义模板。
- 自定义模板必须包含 `{n}` 占位符。
- 旧 `.chapter` 文件没有配置时按全书连续、阿拉伯数字兼容。
- 已存在章节标题不批量改名。
- 章节文件名继续使用全局递增 `chapter-001.md`，不按卷重置。
- 新建章节入口统一使用该配置。

## 审查重点

- 超过99或3999的序号不能暴露为异常或无限循环；正常回退到阿拉伯数字或扩展循环。
- 自定义模板缺少 `{n}` 时保存被阻止，不能生成空白标题。
- 每卷重开模式切换卷后序号按目标卷章节数加1，不能读取全书章节数。
- 旧 `.chapter` 数据缺少配置时继续生成阿拉伯数字标题。
- 已存在章节标题在保存设置后保持不变，设置只影响下一次新建。

---

### 任务 1：章节编号工具与类型

**文件：**
- 修改：`src/renderer/src/types/novel.ts`
- 创建：`tests/unit/chapterNumbering.test.ts`

- [ ] **步骤 1：编写失败的测试**

在 `tests/unit/chapterNumbering.test.ts` 中断言：

```ts
expect(formatChapterNumber(1, 'arabic')).toBe('第1章')
expect(formatChapterNumber(3, 'chinese-lower')).toBe('第三章')
expect(formatChapterNumber(11, 'chinese-lower')).toBe('第十一章')
expect(formatChapterNumber(4, 'chinese-upper')).toBe('第肆章')
expect(formatChapterNumber(4, 'roman')).toBe('第IV章')
expect(formatChapterNumber(7, 'custom', 'Chapter {n}')).toBe('Chapter 7')
expect(getNextChapterNumber({ scope: 'novel', format: 'chinese-lower' }, chapterFile, volumeId)).toBe(4)
expect(getNextChapterNumber({ scope: 'volume', format: 'chinese-lower' }, chapterFile, volumeId)).toBe(2)
```

- [ ] **步骤 2：运行测试确认失败**

运行：`npx vitest run tests/unit/chapterNumbering.test.ts`
预期：FAIL，报缺少 `formatChapterNumber` 或 `getNextChapterNumber`。

- [ ] **步骤 3：实现类型与纯函数**

在 `src/renderer/src/types/novel.ts` 中定义：

- `ChapterNumberingScope`
- `ChapterNumberingFormat`
- `ChapterNumbering`
- `ChapterFile.chapterNumbering?: ChapterNumbering`
- `normalizeChapterNumbering`
- `formatChapterNumber`
- `getNextChapterNumber`

其中缺省配置为 `{ scope: 'novel', format: 'arabic' }`，只作为旧数据兼容；新建小说默认配置由任务2设置为简体中文。

- [ ] **步骤 4：运行测试确认通过**

运行：`npx vitest run tests/unit/chapterNumbering.test.ts`
预期：全部断言通过。

### 任务 2：小说设置保存编号配置

**文件：**
- 修改：`src/renderer/src/components/NovelSettings.tsx`
- 修改：`src/renderer/src/types/novel.ts`

- [ ] **步骤 1：编写设置保存回归测试**

在 `tests/unit/chapterNumbering.test.ts` 中断言 `normalizeChapterNumbering(undefined)` 返回兼容默认值；无效自定义模板被判定为无效。

- [ ] **步骤 2：运行测试确认失败**

运行：`npx vitest run tests/unit/chapterNumbering.test.ts`
预期：缺少 `isValidChapterNumberTemplate` 或默认规范化行为未实现。

- [ ] **步骤 3：实现设置表单与保存逻辑**

在 `NovelSettings` 中新增编号范围与数字格式字段，并在选择自定义格式时显示模板输入框。

保存时：

- 保留 `ChapterFile` 原有字段。
- 保存 `chapterNumbering`。
- 自定义模板校验包含 `{n}`。
- 设置保存后不改写任何已有章节标题。

- [ ] **步骤 4：运行设置测试与类型检查**

运行：`npx vitest run tests/unit/chapterNumbering.test.ts && npm run typecheck`
预期：模板校验、兼容默认值与类型检查通过。

### 任务 3：三个新建入口使用编号设置

**文件：**
- 修改：`src/renderer/src/components/NovelEditorWithSidebar.tsx`

- [ ] **步骤 1：新增三个入口的行为断言**

在章节编号单元测试中断言：

- 顶部新建入口按全书连续序号生成标题。
- 卷右键新建入口按目标卷序号生成标题。
- 新建卷后使用简体中文或阿拉伯格式生成下一章标题。

- [ ] **步骤 2：运行测试确认失败**

运行：`npx vitest run tests/unit/chapterNumbering.test.ts`
预期：入口所需的序号与格式组合未接入纯函数。

- [ ] **步骤 3：接入新建逻辑**

修改顶部新建、卷右键新建和空卷添加入口，把默认标题改为 `formatChapterNumber(getNextChapterNumber(...), numbering.format, numbering.template)`。

- [ ] **步骤 4：运行完整单元测试与类型检查**

运行：`npm run test:unit && npm run typecheck`
预期：22 及以上测试通过，类型检查通过。

### 任务 4：最终构建与验证

**文件：**
- 修改：上述已涉及文件

- [ ] **步骤 1：运行完整构建与 E2E 冒烟测试**

运行：`npm run build && npm run test:unit && npm run test:e2e`
预期：构建、单元测试和 Electron 冒烟测试通过。

- [ ] **步骤 2：提交功能**

运行：

```bash
git add docs/superpowers/specs/2026-12-31-chapter-numbering-design.md \
  docs/superpowers/plans/2026-12-31-chapter-numbering.md \
  src/renderer/src/types/novel.ts \
  src/renderer/src/components/NovelSettings.tsx \
  src/renderer/src/components/NovelEditorWithSidebar.tsx \
  tests/unit/chapterNumbering.test.ts
git diff --cached --check
git -c user.name='Copilot' -c user.email='223556219+Copilot@users.noreply.github.com' commit \
  -m "feat: add chapter numbering settings" \
  -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```
