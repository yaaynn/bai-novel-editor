import { BrowserWindow, Menu, ipcMain, type MenuItemConstructorOptions } from 'electron'
import { channels } from '../utils/channels'
import {
  EDITOR_CONTEXT_MENU_MAX_TEXT_LENGTH,
  type EditorContextMenuPayload
} from '../utils/editor-context-menu'

/** 规范化渲染层传来的选区数据，避免异常 payload 影响菜单构建 */
function normalizePayload(raw: unknown): EditorContextMenuPayload {
  if (!raw || typeof raw !== 'object') {
    return { hasSelection: false, text: '' }
  }
  const data = raw as Partial<EditorContextMenuPayload>
  const text =
    typeof data.text === 'string'
      ? data.text.slice(0, EDITOR_CONTEXT_MENU_MAX_TEXT_LENGTH)
      : ''
  return {
    hasSelection: data.hasSelection === true && text.trim().length > 0,
    text
  }
}

/**
 * 注册编辑器右键菜单。
 * 使用 Electron 原生菜单，保留剪切/复制/粘贴等系统能力；
 * 有选中文本时额外提供“创建资料”，点击后把文本回传渲染层打开创建弹窗。
 */
export function registerEditorContextMenuIpc(): void {
  ipcMain.on(channels.EDITOR_CONTEXT_MENU, (event, raw: unknown) => {
    const { hasSelection, text } = normalizePayload(raw)
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    const template: MenuItemConstructorOptions[] = []
    if (hasSelection) {
      template.push(
        {
          label: '创建资料',
          click: () => {
            // 窗口可能在菜单打开期间被关闭，发送前做一次存活检查
            if (!event.sender.isDestroyed()) {
              event.sender.send(channels.EDITOR_CREATE_LORE, text)
            }
          }
        },
        { type: 'separator' }
      )
    }

    template.push(
      { role: 'cut', label: '剪切', enabled: hasSelection },
      { role: 'copy', label: '复制', enabled: hasSelection },
      { role: 'paste', label: '粘贴' },
      { type: 'separator' },
      { role: 'selectAll', label: '全选' }
    )

    Menu.buildFromTemplate(template).popup({ window: win })
  })
}
