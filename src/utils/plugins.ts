/**
 * 插件系统共享类型与常量。
 * 主进程负责发现、校验与加载资源，渲染层负责展示插件管理器和底部工具标签。
 */

/** 插件资源使用的自定义协议 */
export const PLUGIN_SCHEME = 'app-plugin'

/** 插件能力权限 */
export type PluginPermission = 'editor.read' | 'editor.insert' | 'notify' | 'storage'

/** 权限中文名称：管理器展示与宿主校验共用 */
export const PLUGIN_PERMISSION_LABELS: Record<PluginPermission, string> = {
  'editor.read': '读取章节',
  'editor.insert': '插入正文',
  notify: '应用提示',
  storage: '本地存储'
}

/** 所有允许声明的权限 */
export const PLUGIN_PERMISSIONS = Object.keys(PLUGIN_PERMISSION_LABELS) as PluginPermission[]

/** 插件清单 plugin.json 的结构 */
export interface PluginManifest {
  /** 唯一 id：小写字母、数字、点、下划线、短横线 */
  id: string
  /** 显示名称 */
  name: string
  /** 版本号 */
  version: string
  /** 简介 */
  description?: string
  /** 作者 */
  author?: string
  /** 入口 HTML，必须位于插件目录内 */
  entry: string
  /** 申请的能力 */
  permissions?: PluginPermission[]
}

/** 主进程扫描后返回给渲染层的插件信息 */
export interface PluginDescriptor {
  id: string
  name: string
  version: string
  description?: string
  author?: string
  permissions: PluginPermission[]
  /** 插件所在目录 */
  directory: string
  /** 入口相对路径 */
  entry?: string
  /** iframe 加载地址（仅有效插件提供） */
  entryUrl?: string
  /** 是否启用 */
  enabled: boolean
  /** 清单或入口校验错误；有错误时不可打开 */
  error?: string
}

/** 插件列表与目录信息 */
export interface PluginListResult {
  plugins: PluginDescriptor[]
  /** 默认目录 + 用户添加的外部目录 */
  roots: string[]
  /** 应用数据目录下的默认插件目录 */
  defaultRoot: string
}

/** 主进程持久化的插件设置 */
export interface PluginState {
  /** 用户添加的外部插件目录 */
  roots: string[]
  /** 插件启用状态：未记录的插件默认启用 */
  enabled: Record<string, boolean>
}
