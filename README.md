# 白之书 · bai-novel-editor

一款面向长篇小说创作的桌面编辑器。以「工作区」为单位组织小说，内置 AI 写作、设定库、角色库、关系图与大纲，支持插件扩展。

## 功能特性

- **章节与工作区管理**：按卷 / 章节组织小说，支持多工作区切换，重启后自动恢复上次的标签页会话
- **Markdown 正文编辑**：基于 CodeMirror 的写作体验，支持行距调节、快捷符号输入条
- **AI 写作面板**：右侧停靠式流式对话，支持多会话、选区润色 / 扩写 / 缩写、引用章节与设定、工具调用（插入正文、创建设定）与写作偏好记忆
- **AI 行内续写**：光标停留后自动请求续写，Tab 接受、Esc 忽略，可在状态栏开关与重试
- **设定库与角色库**：设定以工作区内的 `.lore` 文件保存，角色以 `.role` 文件保存；编辑器内提供设定高亮、悬浮卡与自动完成
- **关系图**：可视化人物 / 势力关系，支持多版本、节点连线、导出图片，并可生成摘要注入 AI 写作上下文
- **大纲**：总大纲与分卷大纲独立编辑，支持 AI 生成后人工确认写入
- **插件系统**：插件运行在沙箱 iframe 中，基于受限权限（editor.read / editor.insert / notify / storage）与自定义协议加载，详见[插件开发文档](./docs/plugin-development.md)
- **导出**：支持将小说导出为 docx 文档

## 技术栈

- Electron 45 + electron-vite
- React 19 + TypeScript
- Ant Design 6 + Tailwind CSS 4
- CodeMirror（正文编辑）+ Vditor
- React Flow（关系图）

## 快速开始

### 环境要求

- Node.js 20+（推荐 22）
- macOS / Windows / Linux

### 安装与开发

```bash
# 安装依赖
npm install

# 启动开发环境（渲染层端口固定 5173）
npm run dev

# 类型检查
npm run typecheck

# 代码检查与格式化
npm run lint
npm run format
```

### 构建

```bash
# 当前平台构建
npm run build

# 按平台打包
npm run build:win
npm run build:mac
npm run build:linux
```

## 项目结构

```
src/
├── main/          # 主进程：窗口、菜单、IPC、插件宿主、关系图 / 工作区 / 设定等本地服务
├── preload/       # 预加载脚本：向渲染层暴露受限 API
├── renderer/      # 渲染层：React 界面（组件、编辑器扩展、工具面板、插件管理器）
└── utils/         # 主进程与渲染层共享的类型、通道与工具函数
resources/         # 应用图标等打包资源
docs/              # 开发文档
```

## 数据存储

- 小说数据保存在用户选择的工作区目录中，工作区内的隐藏文件包括：
  - `.lore`：设定库
  - `.chapter`：卷、章节元数据与大纲
  - `.relations.json`：关系图
  - `.role`：角色文件
- AI 服务配置、编辑器设置等应用级配置保存在系统用户数据目录中，敏感密钥经 safeStorage 加密

## 插件

插件默认从应用数据目录下的 `plugins` 文件夹加载（macOS：`~/Library/Application Support/novel-editor/plugins`），支持添加外部目录。插件清单与权限说明见[插件开发文档](./docs/plugin-development.md)。

## 文档

- [插件开发文档](./docs/plugin-development.md)
