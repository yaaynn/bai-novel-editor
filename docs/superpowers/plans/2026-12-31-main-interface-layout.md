# 主界面沉浸式布局实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 将主界面重构为沉浸式写作工作台，强化正文并统一顶栏、资源区、标签区和底部工具的视觉层级。

**架构：** 保留现有 React、Allotment、AntD Tabs/Tree 和 DaisyUI 主壳，只重排 JSX 与语义样式，不改变工作区、标签、保存、分栏或菜单事件。

**技术栈：** React 19、TypeScript、Electron、Ant Design 6、DaisyUI 5、Tailwind 4。

**规格：** [主界面沉浸式布局设计](/Users/will/Coding/novel-editor/docs/superpowers/specs/2026-12-31-main-interface-layout-design.md)

## 全局约束

- 不改变工作区、标签恢复、未保存保护、自动保存、章节切换或快捷键逻辑。
- 保留 macOS 原生菜单与 Windows/Linux 顶部菜单两种入口。
- 保留资源树右键、展开、拖拽、新建和设定库入口。
- 使用 DaisyUI/Tailwind 语义色，不新增硬编码灰色主题。
- 保持 Allotment 分栏与现有窄窗口行为。

## 审查重点

- 顶栏高度和资源区头部不能挤压正文或遮挡标签关闭区。
- 标签活动态不能误报脏状态或破坏关闭确认。
- 资源树悬停与选中反馈不能叠加卷/章节已有背景。
- 底部工具展开和收起不能改变未保存保护或标签恢复。
- 明暗主题切换后滚动条、边框和空状态保持可辨识。

---

### 任务 1：主壳层与顶栏

**文件：**
- 修改：`src/renderer/src/App.tsx`
- 修改：`src/renderer/src/components/TopMenu.tsx`
- 修改：`src/renderer/src/assets/main.scss`

- [ ] **步骤 1：运行现有基线测试**

运行：`npm run test:unit && npm run typecheck`
预期：31 个单元测试和类型检查通过。

- [ ] **步骤 2：重构主壳层和顶栏视觉**

保留 `LoreProvider`、`Allotment`、菜单分发和工作区初始化逻辑，只调整：

- 顶栏高度与边框
- 主容器底色
- 面板间距和分割线
- 顶栏下拉悬停、聚焦与主题入口

- [ ] **步骤 3：运行构建与类型检查**

运行：`npm run build`
预期：主壳层可编译并正常启动。

### 任务 2：资源管理器

**文件：**
- 修改：`src/renderer/src/components/Explorer.tsx`
- 修改：`src/renderer/src/assets/main.scss`

- [ ] **步骤 1：重构资源管理器头部与设定入口**

保留右键菜单、文件树、刷新、切换工作区、新建小说和设定入口回调，只调整头部密度、分组和操作反馈。

- [ ] **步骤 2：统一树形节点悬停与选中样式**

保持展开箭头、卷图标和章节内容的现有结构，只使用主题语义色和细边框，不叠加强底色。

- [ ] **步骤 3：运行类型检查与单元测试**

运行：`npm run typecheck && npm run test:unit`
预期：全部通过。

### 任务 3：标签区、空状态与底部工具

**文件：**
- 修改：`src/renderer/src/components/MainEditWindow.tsx`
- 修改：`src/renderer/src/components/BottomToolbarComponent/index.tsx`
- 修改：`src/renderer/src/assets/main.scss`

- [ ] **步骤 1：重构标签栏与空状态**

保留 `Tabs`、`activeKey`、关闭处理、标签恢复和渲染逻辑，只调整导航高度、活动态、图标和空状态引导。

- [ ] **步骤 2：统一底部工具标签视觉**

保留插件、工具标签、关闭确认和可收起行为，只调整标签栏高度、边框和悬停反馈。

- [ ] **步骤 3：运行完整验证**

运行：`npm run test:unit && npm run typecheck && npm run test:e2e`
预期：31 个单元测试、类型检查和 3 个 Electron 冒烟测试通过。

### 任务 4：最终提交

**文件：**
- 修改：本计划涉及的主界面组件与样式

- [ ] **步骤 1：运行完整构建**

运行：`npm run build`
预期：应用构建成功。

- [ ] **步骤 2：提交中文备注**

提交作者为 `yaaynn <yaaynn@gmail.com>`，保留 Co-authored-by 标记。
