# AI 写作面板布局实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 将 AI 写作面板重构为标题栏、消息流、底部写作卡片组成的三层助手布局。

**架构：** 保留 `AIWritingPanel` 的所有状态、流事件和业务方法，只重排其 JSX 与样式；拆分底部写作卡片为可独立维护的结构，新增折叠高级设置区域，不改变请求协议。

**技术栈：** React 19、TypeScript、Ant Design、Tailwind、DaisyUI、Electron。

**规格：** [AI 写作面板布局设计](/Users/will/Coding/novel-editor/docs/superpowers/specs/2026-12-31-ai-writing-panel-layout-design.md)

## 全局约束

- 保留右侧停靠分栏、拖拽宽度和关闭面板行为。
- 保留会话、流式生成、停止、快捷指令、引用、插入、替换、复制和重新生成功能。
- 不改变 AI 请求参数、工具确认、上下文裁剪或会话存储逻辑。
- 高级设置折叠，不再常驻两行服务与模型选择。
- 使用 DaisyUI/Tailwind 语义色，不新增硬编码灰色主题样式。
- 面板窄于约 360px 时保持可用，快捷指令横向滚动。

## 审查重点

- 重排布局时不能卸载正在流式生成的面板或丢失输入草稿。
- 窄面板下发送按钮、模式和设置入口不可重叠。
- 快捷指令、引用标签和文本区同时存在时不能撑出底部面板。
- 会话切换后消息区仍滚到底部或保留用户停留位置。
- 设置折叠区展开后不会挤掉整个消息区或阻止发送。

---

### 任务 1：重构写作输入卡片

**文件：**
- 修改：`src/renderer/src/components/AIWritingComposer.tsx`

- [ ] **步骤 1：写布局回归断言**

在 `tests/e2e/app-smoke.spec.ts` 中增加可读结构断言，要求应用启动后能保留原有选择页行为；界面打开前不新增依赖。

- [ ] **步骤 2：运行 E2E 确认基线通过**

运行：`npm run test:e2e`
预期：现有 3 个冒烟测试通过，作为布局重构前基线。

- [ ] **步骤 3：重构 `AIWritingComposer` 外观**

保留现有 props 签名；把底部结构改为：

- 外层：圆角、细边框、主题语义色卡片
- 顶部：引用区
- 中部：文本区
- 快捷区：由父组件传入，保留横向滚动
- 底部：模式或紧凑状态、发送/停止按钮

不接入新状态，不修改 `onSend`、`onStop` 或 Enter 发送逻辑。

- [ ] **步骤 4：运行类型检查**

运行：`npm run typecheck`
预期：Node 与 Web 类型检查通过。

### 任务 2：重构 AI 面板消息区与壳层

**文件：**
- 修改：`src/renderer/src/components/AIWritingPanel.tsx`

- [ ] **步骤 1：建立布局回归基线**

运行：`npm run test:unit`
预期：现有单元测试通过，布局改动前不破坏纯逻辑。

- [ ] **步骤 2：重构标题栏与消息区**

保留所有现有状态与事件回调；只修改 JSX/className：

- 标题栏使用主题语义色和紧凑间距
- 消息区使用更轻的气泡，不叠加多余灰色卡片
- 用户消息保留靠右和引用标签
- 工具步骤保留原确认和拒绝逻辑
- 空状态只保留一句引导

- [ ] **步骤 3：精简底部设置区域**

将模式、提供商、模型和高级上下文设置移到折叠内容；发送卡片只保留模式快捷入口与发送动作。

- [ ] **步骤 4：运行完整类型与单元测试**

运行：`npm run test:unit && npm run typecheck`
预期：全部通过。

### 任务 3：窄宽度与主题验证

**文件：**
- 修改：`src/renderer/src/components/AIWritingPanel.tsx`
- 修改：`src/renderer/src/components/AIWritingComposer.tsx`
- 修改：`src/renderer/src/assets/main.scss`

- [ ] **步骤 1：运行构建与 E2E 冒烟**

运行：`npm run build && npm run test:e2e`
预期：构建和 3 个现有冒烟测试通过。

- [ ] **步骤 2：人工检查面板布局**

启动应用并打开一部小说与 AI 面板，检查：

- 360px 默认宽度
- 面板压缩到约 300px
- 展开设置后再收起
- 亮色与暗色主题
- 流式回复、停止、插入和会话切换

- [ ] **步骤 3：提交布局重构**

提交中文备注，保留作者与合作者标记。
