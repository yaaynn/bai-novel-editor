/**
 * 软件设置的共享类型、默认值与纯工具函数。
 * 持久化由主进程写入 userData/app-settings.json，这里只放与 Electron 无关的部分。
 */

/** 软件设置：空字符串表示跟随默认 */
export interface AppSettings {
  /** 界面字体（全应用 UI） */
  uiFontFamily: string
  /** 小说正文字体（CodeMirror 编辑区） */
  editorFontFamily: string
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  uiFontFamily: '',
  editorFontFamily: ''
}

/** 字体字段最大长度：防止异常超长值写盘 */
export const APP_SETTINGS_MAX_FONT_LENGTH = 100

/** 枚举系统字体失败时的内置候选清单 */
export const FALLBACK_FONTS: readonly string[] = [
  '系统默认',
  '苹方-简',
  '宋体-简',
  '楷体',
  '黑体-简',
  '思源黑体',
  '微软雅黑',
  'Menlo',
  'Consolas',
  '等宽'
]

/** 校验并归一化磁盘/IPC 传入的设置：未知字段忽略、非法值回退默认 */
export function normalizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APP_SETTINGS }
  const value = raw as Record<string, unknown>
  const normalizeFont = (input: unknown): string =>
    typeof input === 'string' ? input.trim().slice(0, APP_SETTINGS_MAX_FONT_LENGTH) : ''
  return {
    uiFontFamily: normalizeFont(value.uiFontFamily),
    editorFontFamily: normalizeFont(value.editorFontFamily)
  }
}

/** 字体候选清单上限：装了大量字体的机器避免生成超长下拉 */
export const APP_SETTINGS_MAX_FONTS = 500

/** 把系统字体枚举结果归一化为候选清单：取 fullName、去重、剔除空值、按 zh-CN 排序、截断上限 */
export function normalizeFontList(
  fonts: ReadonlyArray<{ fullName?: string }>
): string[] {
  const seen = new Set<string>()
  const list: string[] = []
  for (const font of fonts) {
    const name = font.fullName?.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    list.push(name)
  }
  return list.sort((a, b) => a.localeCompare(b, 'zh-CN')).slice(0, APP_SETTINGS_MAX_FONTS)
}

/** 把设置应用到样式根：非空写入 CSS 变量，空值移除变量回退默认字体栈 */
export function applyAppSettings(
  settings: AppSettings,
  root: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>
): void {
  if (settings.uiFontFamily) {
    root.setProperty('--app-ui-font', settings.uiFontFamily)
  } else {
    root.removeProperty('--app-ui-font')
  }
  if (settings.editorFontFamily) {
    root.setProperty('--novel-font-family', settings.editorFontFamily)
  } else {
    root.removeProperty('--novel-font-family')
  }
}
