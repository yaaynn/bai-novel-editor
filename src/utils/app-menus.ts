/**
 * 应用菜单的共享配置（纯数据，不依赖 React / antd / Electron）。
 * 渲染层顶部菜单与 macOS 原生菜单都从这里生成，避免两套菜单文案和行为不一致。
 */

/** 应用显示名称：用于 macOS 原生菜单的应用菜单标题 */
export const APP_DISPLAY_NAME = '小说编辑器'

/** 菜单项类型：普通项或分隔线 */
export type AppMenuItemType = 'item' | 'separator'

/** 单个菜单项定义 */
export interface AppMenuItem {
  key: string
  label?: string
  type?: AppMenuItemType
  /** 原生菜单快捷键（Electron accelerator 格式，界面菜单忽略此字段） */
  accelerator?: string
  /** Electron 原生菜单的系统角色，如 undo / copy / selectAll */
  role?: string
  /** 仅在 macOS 原生菜单中显示（系统标准编辑项），界面菜单会过滤掉 */
  nativeOnly?: boolean
  children?: AppMenuItem[]
}

/** 顶层菜单分组 */
export interface AppMenuGroup {
  key: string
  label: string
  children: AppMenuItem[]
}

/** 菜单命令的 key 统一在此定义，避免主进程和渲染层写错字符串 */
export const AppMenuKeys = {
  openWorkspace: 'file:open-workspace',
  recentWorkspaces: 'file:recent-workspaces',
  closeWorkspace: 'file:close-workspace',
  newNovel: 'file:new-novel',
  closeTab: 'file:close-tab',
  exportMarkdown: 'file:export-md',
  exportTxt: 'file:export-txt',
  exportDocx: 'file:export-docx',
  exportPicker: 'file:export-picker',
  appSettings: 'file:app-settings',
  quit: 'file:quit',
  saveChapter: 'edit:save',
  quickPlot: 'edit:quick-plot',
  reload: 'view:reload',
  fullscreen: 'view:fullscreen',
  devtools: 'view:devtools',
  createNameTool: 'create-name-tool',
  sayTool: 'say-tool',
  randomTool: 'random-tool',
  systemPanelTool: 'system-panel-tool',
  pluginsManager: 'plugins:manager',
  pluginsOpenDirectory: 'plugins:open-directory',
  pluginsRefresh: 'plugins:refresh',
  loreLibrary: 'lore:library',
  loreRelations: 'lore:relations',
  loreCharacter: 'lore:character',
  loreScene: 'lore:scene',
  loreEquipment: 'lore:equipment',
  loreSkill: 'lore:skill',
  loreFaction: 'lore:faction',
  shortcuts: 'help:shortcuts',
  checkUpdate: 'help:check-update',
  about: 'help:about'
} as const

/** 顶部/原生菜单共用的菜单树 */
export const appMenus: AppMenuGroup[] = [
  {
    key: 'menu-file',
    label: '文件',
    children: [
      {
        key: AppMenuKeys.openWorkspace,
        label: '打开工作区…',
        accelerator: 'CmdOrCtrl+O'
      },
      { key: AppMenuKeys.recentWorkspaces, label: '最近工作区…' },
      { key: AppMenuKeys.closeWorkspace, label: '关闭工作区' },
      { key: AppMenuKeys.newNovel, label: '新建小说', accelerator: 'CmdOrCtrl+N' },
      { key: 'file:divider-1', type: 'separator' },
      { key: AppMenuKeys.closeTab, label: '关闭当前标签页', accelerator: 'CmdOrCtrl+W' },
      { key: 'file:divider-2', type: 'separator' },
      { key: AppMenuKeys.exportMarkdown, label: '导出为 Markdown' },
      { key: AppMenuKeys.exportTxt, label: '导出为 TXT' },
      { key: AppMenuKeys.exportDocx, label: '导出为 DOCX' },
      {
        key: AppMenuKeys.exportPicker,
        label: '导出…（选择格式）',
        accelerator: 'CmdOrCtrl+Shift+E'
      },
      { key: 'file:divider-3', type: 'separator' },
      { key: AppMenuKeys.appSettings, label: '软件设置…', accelerator: 'CmdOrCtrl+,' },
      { key: 'file:divider-4', type: 'separator' },
      // macOS 的 Cmd+Q 由应用菜单的系统“退出”项提供，这里不重复绑定快捷键
      { key: AppMenuKeys.quit, label: '退出' }
    ]
  },
  {
    key: 'menu-edit',
    label: '编辑',
    children: [
      {
        key: AppMenuKeys.saveChapter,
        label: '保存当前章节',
        accelerator: 'CmdOrCtrl+S'
      },
      {
        key: AppMenuKeys.quickPlot,
        label: '快速写剧情',
        accelerator: 'CmdOrCtrl+I'
      },
      // 以下为 macOS 原生菜单专用的系统标准项，保证输入框内复制粘贴等操作可用
      { key: 'edit:divider-1', type: 'separator', nativeOnly: true },
      { key: 'edit:undo', label: '撤销', role: 'undo', nativeOnly: true },
      { key: 'edit:redo', label: '重做', role: 'redo', nativeOnly: true },
      { key: 'edit:divider-2', type: 'separator', nativeOnly: true },
      { key: 'edit:cut', label: '剪切', role: 'cut', nativeOnly: true },
      { key: 'edit:copy', label: '复制', role: 'copy', nativeOnly: true },
      { key: 'edit:paste', label: '粘贴', role: 'paste', nativeOnly: true },
      { key: 'edit:select-all', label: '全选', role: 'selectAll', nativeOnly: true }
    ]
  },
  {
    key: 'menu-view',
    label: '查看',
    children: [
      {
        key: AppMenuKeys.reload,
        label: '重新加载',
        accelerator: 'CmdOrCtrl+R'
      },
      {
        key: AppMenuKeys.fullscreen,
        label: '切换全屏',
        accelerator: 'Ctrl+Cmd+F'
      },
      {
        key: AppMenuKeys.devtools,
        label: '开发者工具',
        accelerator: 'Alt+Cmd+I'
      }
    ]
  },
  {
    key: 'menu-tool',
    label: '工具',
    children: [
      { key: AppMenuKeys.createNameTool, label: '起名工具' },
      { key: AppMenuKeys.sayTool, label: '说话工具' },
      { key: AppMenuKeys.randomTool, label: '随机工具' },
      { key: AppMenuKeys.systemPanelTool, label: '系统面板工具' }
    ]
  },
  {
    key: 'menu-plugins',
    label: '插件',
    children: [
      { key: AppMenuKeys.pluginsManager, label: '插件管理…' },
      { key: AppMenuKeys.pluginsOpenDirectory, label: '打开插件目录' },
      { key: AppMenuKeys.pluginsRefresh, label: '重新扫描插件' }
    ]
  },
  {
    key: 'menu-lore',
    label: '设定',
    children: [
      { key: AppMenuKeys.loreLibrary, label: '设定库' },
      { key: AppMenuKeys.loreRelations, label: '关系图' },
      { key: 'lore:divider-1', type: 'separator' },
      { key: AppMenuKeys.loreCharacter, label: '人物' },
      { key: AppMenuKeys.loreScene, label: '场景' },
      { key: AppMenuKeys.loreEquipment, label: '装备' },
      { key: AppMenuKeys.loreSkill, label: '技能' },
      { key: AppMenuKeys.loreFaction, label: '势力' }
    ]
  },
  {
    key: 'menu-help',
    label: '帮助',
    children: [
      { key: AppMenuKeys.shortcuts, label: '快捷键说明' },
      { key: 'help:divider-1', type: 'separator' },
      { key: AppMenuKeys.checkUpdate, label: '检查更新…' },
      { key: AppMenuKeys.about, label: '关于' }
    ]
  }
]
