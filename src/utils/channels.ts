export const channels = {
  GET_DIRECTORY_TREE: 'get-directory-tree',
  SET_WATCH_DIRECTORY: 'set-watch-directory',
  // 工作区历史：由主进程持久化，dev / preview / 打包版共享
  WORKSPACE_GET_STATE: 'workspace-get-state',
  WORKSPACE_REMEMBER: 'workspace-remember',
  WORKSPACE_REMOVE: 'workspace-remove',
  WORKSPACE_CLEAR: 'workspace-clear',
  WORKSPACE_IMPORT: 'workspace-import',
  // 编辑器偏好：AI 行内提示开关与自定义提示词
  EDITOR_SETTINGS_GET: 'editor-settings-get',
  EDITOR_SETTINGS_SAVE: 'editor-settings-save',
  // 编辑器右键菜单：选中文本后可直接创建资料
  EDITOR_CONTEXT_MENU: 'editor-context-menu',
  EDITOR_CREATE_LORE: 'editor-create-lore',
  SAVE_FILE: 'save-file',
  READ_FILE: 'read-file',
  OPEN_DIRECTORY_DIALOG: 'open-directory-dialog',
  // 设定库：工作区根目录 .lore 文件的读取与原子写入
  READ_LORE: 'read-lore',
  SAVE_LORE: 'save-lore',
  // 设定头像：主进程读取工作区图片并转 data URL
  READ_LORE_AVATAR: 'read-lore-avatar',
  // 关系图：小说目录 .relations.json 的读取、原子保存、损坏备份与 PNG 导出
  READ_RELATIONS: 'read-relations',
  SAVE_RELATIONS: 'save-relations',
  RECOVER_RELATIONS: 'recover-relations',
  EXPORT_RELATIONS_IMAGE: 'export-relations-image',
  // AI 设定提取：设置读取、配置/提示词变更与提取请求
  LORE_AI_GET_SETTINGS: 'lore-ai-get-settings',
  LORE_AI_SAVE_SETTINGS: 'lore-ai-save-settings',
  LORE_AI_EXTRACT: 'lore-ai-extract',
  // AI 补全单个设定：别名 / 简介 / 详情
  LORE_AI_COMPLETE: 'lore-ai-complete',
  // AI 写作：流式聊天生成、取消与主进程事件推送
  AI_WRITING_STREAM: 'ai-writing-stream',
  AI_WRITING_CANCEL: 'ai-writing-cancel',
  AI_WRITING_STREAM_EVENT: 'ai-writing-stream-event',
  // AI 写作：动作类工具的用户确认回传
  AI_WRITING_TOOL_CONFIRM: 'ai-writing-tool-confirm',
  // AI 配置：扫描提供商提供的模型列表
  LORE_AI_LIST_MODELS: 'lore-ai-list-models',
  // AI 网络代理：测试连接与读取系统代理
  LORE_AI_PROXY_TEST: 'lore-ai-proxy-test',
  LORE_AI_PROXY_RESOLVE: 'lore-ai-proxy-resolve',
  // 插件系统：扫描、启用状态、外部目录与资源打开
  PLUGINS_LIST: 'plugins-list',
  PLUGINS_SET_ENABLED: 'plugins-set-enabled',
  PLUGINS_ADD_ROOT: 'plugins-add-root',
  PLUGINS_REMOVE_ROOT: 'plugins-remove-root',
  PLUGINS_OPEN_DIRECTORY: 'plugins-open-directory',
  // 在线更新：检查 / 下载 / 安装 / 打开发布页与状态推送
  UPDATE_GET_STATUS: 'update-get-status',
  UPDATE_CHECK: 'update-check',
  UPDATE_DOWNLOAD: 'update-download',
  UPDATE_INSTALL: 'update-install',
  UPDATE_OPEN_RELEASES: 'update-open-releases',
  UPDATE_STATUS: 'update-status',
  // 主题：同步原生窗口边框与系统菜单的明暗外观
  SET_NATIVE_THEME: 'set-native-theme',
  // 软件设置窗口：打开窗口、读取/保存与跨窗口广播
  APP_SETTINGS_OPEN: 'app-settings-open',
  APP_SETTINGS_GET: 'app-settings-get',
  APP_SETTINGS_SAVE: 'app-settings-save',
  APP_SETTINGS_CHANGED: 'app-settings-changed'
}
