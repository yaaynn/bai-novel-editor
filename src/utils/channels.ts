export const channels = {
  GET_DIRECTORY_TREE: 'get-directory-tree',
  SET_WATCH_DIRECTORY: 'set-watch-directory',
  SAVE_FILE: 'save-file',
  READ_FILE: 'read-file',
  OPEN_DIRECTORY_DIALOG: 'open-directory-dialog',
  // 设定库：工作区根目录 .lore 文件的读取与原子写入
  READ_LORE: 'read-lore',
  SAVE_LORE: 'save-lore',
  // 设定头像：主进程读取工作区图片并转 data URL
  READ_LORE_AVATAR: 'read-lore-avatar',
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
  LORE_AI_LIST_MODELS: 'lore-ai-list-models'
}
