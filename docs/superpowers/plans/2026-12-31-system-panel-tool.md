# 系统面板工具实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 新增系统面板工具，支持状态、战斗、任务奖励和自定义模板，提供 AI 填充、Markdown/纯文本/JSON 输出、复制与插入正文。

**架构：** 在现有底部工具注册表中新增独立 React 工具；纯模板与渲染逻辑放进工具目录的工具模块；AI 复用 `useToolAIWriting`；草稿与模板使用 localStorage；复制与插入复用现有编辑器入口。

**技术栈：** React 19、TypeScript、Ant Design、Tailwind/DaisyUI、现有工具侧 AI 流式接口。

**规格：** [系统面板工具设计](/Users/will/Coding/novel-editor/docs/superpowers/specs/2026-12-31-system-panel-tool-design.md)

## 全局约束

- 顶部工具菜单与底部工具注册表都可打开工具。
- 内置模板包括通用状态、战斗、任务奖励和自定义。
- 输出格式支持 Markdown、纯文本和 JSON。
- AI 填充使用现有工具侧流式 AI 和默认写作供应商。
- AI 解析失败时保留现有草稿并提示，不写入部分或错误字段。
- 复制和插入正文复用现有剪贴板和 `insertIntoActiveEditor`。
- 不修改 `.lore`、章节索引或角色设定。

## 审查重点

- AI 返回合法 JSON 时逐字段覆盖，但缺失字段保持原值或空值，不覆盖成错误内容。
- 自定义模板删除、重命名和保存不会删除内置模板。
- Markdown、纯文本和 JSON 渲染对特殊字符、换行和引号有稳定转义。
- 当前没有活动编辑器时插入返回提示，不伪装成功。
- localStorage 数据损坏时回退内置模板，不阻止手动填写。
- 面板底部工具窄宽度下仍可滚动、编辑和切换格式。

---

### 任务 1：模板数据与格式渲染

**文件：**
- 创建：`src/renderer/src/tools/SystemPanelTool/system-panel-data.ts`
- 创建：`tests/unit/systemPanel.test.ts`

- [ ] **步骤 1：编写失败测试**

在 `tests/unit/systemPanel.test.ts` 中断言：

```ts
expect(renderSystemPanel(template, 'markdown')).toContain('| 等级 |')
expect(renderSystemPanel(template, 'text')).toContain('等级：12')
expect(JSON.parse(renderSystemPanel(template, 'json'))).toEqual({ 等级: '12' })
expect(parseSystemPanelAIResult('{"等级":"12"}', template)).toEqual(template with 等级 12)
expect(parseSystemPanelAIResult('not json', template)).toBe(template)
```

- [ ] **步骤 2：运行测试确认失败**

运行：`npx vitest run tests/unit/systemPanel.test.ts`
预期：FAIL，缺少模板与渲染函数。

- [ ] **步骤 3：实现模板与格式函数**

实现：

- `SystemPanelField`
- `SystemPanelTemplate`
- `SystemPanelFormat`
- `builtinSystemPanelTemplates`
- `renderSystemPanel`
- `parseSystemPanelAIResult`

内置模板至少覆盖通用状态、战斗、任务奖励；自定义模板返回空字段模型。

- [ ] **步骤 4：运行测试确认通过**

运行：`npx vitest run tests/unit/systemPanel.test.ts`
预期：模板渲染与 AI JSON 解析测试通过。

### 任务 2：系统面板工具界面

**文件：**
- 创建：`src/renderer/src/tools/SystemPanelTool/index.tsx`
- 修改：`src/renderer/src/utils/LocalStorageKeys.ts`

- [ ] **步骤 1：实现模板切换与字段编辑**

界面包含模板选择、模板名称、字段编辑、格式切换、预览和操作区。

自定义模板允许新增字段、删除字段、修改标签和值；保存模板到 localStorage。

- [ ] **步骤 2：实现复制、插入与模板持久化**

复制使用 `navigator.clipboard.writeText`；插入使用 `insertIntoActiveEditor` 并在成功失败时提示。

- [ ] **步骤 3：运行类型检查**

运行：`npm run typecheck`
预期：工具组件与纯模块类型正确。

### 任务 3：接入工具侧 AI

**文件：**
- 修改：`src/renderer/src/tools/SystemPanelTool/index.tsx`

- [ ] **步骤 1：接入 `useToolAIWriting`**

AI 系统提示词要求纯 JSON、只返回模板字段、缺失使用空值；用户输入作为补充描述。

- [ ] **步骤 2：解析流式文本并替换字段**

生成完成后调用 `parseSystemPanelAIResult`；解析失败保留草稿并提示；合法字段逐项覆盖。

- [ ] **步骤 3：运行完整类型与单元测试**

运行：`npm run test:unit && npm run typecheck`
预期：全部通过。

### 任务 4：注册工具入口

**文件：**
- 修改：`src/renderer/src/tools/index.tsx`
- 修改：`src/utils/app-menus.ts`
- 修改：`src/renderer/src/App.tsx`

- [ ] **步骤 1：注册底部工具**

在工具注册表新增 `system-panel-tool`。

- [ ] **步骤 2：注册顶部菜单入口**

顶部工具菜单新增“系统面板工具”，复用 `top-toolbar:window:open` 事件。

- [ ] **步骤 3：运行完整构建与测试**

运行：`npm run build && npm run test:unit && npm run test:e2e`
预期：构建、单元测试和 Electron 冒烟测试通过。
