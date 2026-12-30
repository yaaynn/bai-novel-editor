# 小说编辑器界面焕新实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 将现有小说编辑器统一为沉浸式写作工作台，增强工作区、资源、标签、章节与编辑区的视觉层级和操作反馈。

**架构：** 保留现有 React/AntD/DaisyUI 双组件体系和 Electron 接口，只在界面层增加共享主题 token、组件状态样式与窄窗口响应式规则，不改文件格式和编辑核心逻辑。

**技术栈：** React 19、TypeScript、Electron、Ant Design 6、DaisyUI 5、Tailwind 4、Vite、Vitest、Playwright。

**规格：** [界面焕新设计](/Users/will/Coding/novel-editor/docs/superpowers/specs/2026-12-31-ui-overhaul-design.md)

## 全局约束

- 保持 `.chapter`、章节 Markdown、角色文件格式和现有快捷键不变。
- 保留标签恢复、未保存确认、自动保存与切章保存行为。
- 保持 macOS 原生菜单和非 macOS 顶部菜单两条入口可用。
- 保持现有嵌套分栏结构，不改成常驻三栏。
- Electron 内容区宽度低于 720px 时，在小说标签内把章节树收起为可展开抽屉。
- 明暗主题切换沿用现有 `theme.ts` 与 `ThemeProvider`，不新增第二套主题源。
- 动效仅使用短时透明度、背景和边框过渡，不使用大幅位移或装饰性动画。

## 审查重点

- 明暗主题切换时，底色、正文、边框、输入框和弹窗仍有足够对比；最可能影响的是 AntD portal 与 DaisyUI 自定义 token 的颜色不一致。
- 窗口宽度低于 720px 时，章节抽屉打开不会遮挡正文或使分栏宽度失控；最可能影响的是现有固定最小分栏尺寸。
- 标签恢复时不能因新增空状态和加载态把空标签列表持久化回写；最可能影响的是启动恢复竞态。
- 工作区切换与未保存保护仍可执行；最可能影响的是主壳层新增容器或事件拦截。
- 章节切换、搜索、拖拽排序和未保存确认仍可工作；最可能影响的是章节面板拆成抽屉后的条件渲染。

## 文件结构

- 修改：`src/renderer/src/assets/base.css` 与 `src/renderer/src/assets/main.scss`，集中主题 token、AntD覆盖、滚动条和通用层级。
- 修改：`src/renderer/src/components/WorkspaceSelector.tsx` 与 `WorkspaceHistoryList.tsx`，重构工作区选择页和历史列表。
- 修改：`src/renderer/src/App.tsx`，补充主壳层层级、加载态和面板边框。
- 修改：`src/renderer/src/components/TopMenu.tsx`，统一顶部菜单密度、悬停和主题入口。
- 修改：`src/renderer/src/components/Explorer.tsx`，重构资源管理器头部、工具入口、树和空状态。
- 修改：`src/renderer/src/components/MainEditWindow.tsx`，重构标签栏、空状态和主编辑区容器。
- 修改：`src/renderer/src/components/NovelEditorWithSidebar.tsx`，重构章节工具栏与 720px 抽屉响应式。
- 修改：`tests/e2e/app-smoke.spec.ts`，覆盖重构后的启动页、主题和编辑壳层可见性。

---

### 任务 1：主题 token 与界面回归测试

**文件：**
- 修改：`src/renderer/src/assets/base.css`
- 修改：`src/renderer/src/assets/main.scss`
- 修改：`src/renderer/src/providers/ThemeProvider.tsx`
- 修改：`tests/e2e/app-smoke.spec.ts`

- [ ] **步骤 1：在启动页冒烟测试中增加主题切换断言**

在 `tests/e2e/app-smoke.spec.ts` 中增加测试：

```ts
test('工作区选择页可切换明暗主题', async () => {
  // 断言 html[data-theme] 初始存在且切换按钮可用
  // 点击 ThemeToggle 后断言 data-theme 在 light/dark 间切换
})
```

- [ ] **步骤 2：运行 E2E 测试确认失败**

运行：`npm run test:e2e`
预期：新增主题断言失败或选择按钮名称与实现不一致，体现测试先固定交互。

- [ ] **步骤 3：统一主题 token 与共享组件样式**

在 `base.css` 和 `main.scss` 中增加沉浸式工作台所需的应用层变量、AntD/滚动条覆盖和面板样式；在 `ThemeProvider.tsx` 中把 AntD 主色与 DaisyUI 主题保持一致。

- [ ] **步骤 4：运行 E2E 和类型检查**

运行：`npm run test:e2e && npm run typecheck`
预期：启动页测试通过，节点与 Web 类型检查通过。

### 任务 2：工作区选择页与最近工作区

**文件：**
- 修改：`src/renderer/src/components/WorkspaceSelector.tsx`
- 修改：`src/renderer/src/components/WorkspaceHistoryList.tsx`
- 修改：`tests/e2e/app-smoke.spec.ts`

- [ ] **步骤 1：增加工作区选择页结构断言**

在 `app-smoke.spec.ts` 中断言选择页存在主标题、主操作按钮和最近工作区区域；空历史时不再使用纯空白占位。

- [ ] **步骤 2：运行单个启动测试确认当前视觉结构不满足新断言**

运行：`npx playwright test tests/e2e/app-smoke.spec.ts -g "启动后退出加载态"`
预期：FAIL，至少缺少新区域语义或可见文案。

- [ ] **步骤 3：重构选择页和历史卡片**

保留 `WorkspaceSelectorProps` 与 `WorkspaceHistoryListProps` 签名，主操作仍调用现有目录选择；历史项保留打开、移除、清空和最近时间行为。

- [ ] **步骤 4：运行启动测试与工作区单元测试**

运行：`npx vitest run tests/unit/workspaceHistory.test.ts && npx playwright test tests/e2e/app-smoke.spec.ts -g "启动后退出加载态"`
预期：历史逻辑与选择页启动回归均通过。

### 任务 3：应用壳层、顶部菜单与资源管理器

**文件：**
- 修改：`src/renderer/src/App.tsx`
- 修改：`src/renderer/src/components/TopMenu.tsx`
- 修改：`src/renderer/src/components/Explorer.tsx`

- [ ] **步骤 1：为资源管理器头部和主壳层增加可见状态测试**

在 e2e 冒烟测试中断言工作区加载完成后根容器不是模板背景，且 macOS 原生模式下主题入口仍可在资源管理器找到。

- [ ] **步骤 2：实现主壳层与顶栏视觉重构**

主壳层保留 `LoreProvider`、`Allotment` 和 `BottomToolbarComponent` 结构，只替换边框、底色、loading 与面板间距。

- [ ] **步骤 3：重构资源管理器与设定入口**

保留 `ExplorerProps`、`FILE_TYPES`、右键菜单、新建小说和资源树事件；只调整头部密度、工具入口、选中态、悬停态和空状态。

- [ ] **步骤 4：运行类型检查与相关启动测试**

运行：`npm run typecheck && npx playwright test tests/e2e/app-smoke.spec.ts`
预期：类型检查通过，启动页和工作区历史测试通过。

### 任务 4：主标签区与空状态

**文件：**
- 修改：`src/renderer/src/components/MainEditWindow.tsx`
- 修改：`src/renderer/src/assets/main.scss`

- [ ] **步骤 1：增加标签栏状态断言**

在现有工作区 e2e 测试基础上为主标签区空状态增加可见文案断言，文案为“从左侧资源管理器打开文件开始编辑”。

- [ ] **步骤 2：重构标签栏和空状态**

保留 `Tabs` 的 `activeKey`、`onChange`、`onEdit`、标签 key 与 `renderTabContent`，只调整导航高度、活动标识、关闭区、图标和无标签占位。

- [ ] **步骤 3：运行标签单元测试与类型检查**

运行：`npx vitest run tests/unit/workspaceTabs.test.ts && npm run typecheck`
预期：标签恢复逻辑和类型均通过。

### 任务 5：章节面板与窄窗口抽屉

**文件：**
- 修改：`src/renderer/src/components/NovelEditorWithSidebar.tsx`
- 修改：`src/renderer/src/assets/main.scss`

- [ ] **步骤 1：编写窄窗口行为测试**

为章节面板增加一个可测试的容器宽度分支：在 `720px` 以下渲染抽屉入口，并断言分栏中不再渲染常驻章节面板。

- [ ] **步骤 2：实现抽屉与工具栏视觉重构**

保留现有搜索、卷展开、新建、关系图、大纲、导出、拖拽排序和章节切换逻辑；使用 AntD `Drawer` 或等价现有组件承载章节树，在宽度恢复后恢复分栏。

- [ ] **步骤 3：运行类型检查与章节工作区相关测试**

运行：`npm run typecheck && npm run test:unit`
预期：响应式分支类型正确，现有工作区、标签与代理逻辑测试通过。

### 任务 6：最终界面验证与分支审查

**文件：**
- 修改：`src/renderer/src/assets/base.css`
- 修改：`src/renderer/src/assets/main.scss`
- 修改：上述已涉及组件（必要修正）

- [ ] **步骤 1：运行完整构建与测试**

运行：`npm run build && npm run test:unit && npm run test:e2e`
预期：构建、单元测试和 Electron 冒烟测试全部通过。

- [ ] **步骤 2：人工检查两套主题和窄窗口**

启动应用，分别检查亮色、暗色、默认工作区选择页、打开工作区、打开小说、切章、窗口低于720px与底部工具展开。

- [ ] **步骤 3：运行分支代码审查并修正高置信问题**

审查 `git diff --stat` 与 `git diff --check`，修正未保存、主题、分栏或可访问性回归，不扩展到无关重构。

- [ ] **步骤 4：提交界面焕新**

运行：

```bash
git add docs/superpowers/specs/2026-12-31-ui-overhaul-design.md \
  docs/superpowers/plans/2026-12-31-ui-overhaul.md \
  src/renderer/src tests/e2e/app-smoke.spec.ts
git diff --cached --check
git diff --cached --stat
git commit -m "feat: refresh novel editor workspace UI"
```
