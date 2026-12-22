/**
 * 应用主题：DaisyUI 通过 <html data-theme> 切换主题。
 * 这里集中处理初始化、持久化与跨组件同步，避免多个切换按钮状态不一致。
 */

export type ThemeMode = 'light' | 'dark'

const THEME_STORAGE_KEY = 'novel-editor:theme'
const THEME_CHANGE_EVENT = 'novel-editor:theme-change'

/** 当前主题；由 initTheme 在 React 渲染前初始化 */
let currentTheme: ThemeMode = 'light'

/** 读取系统偏好，作为首次启动的默认值 */
function getSystemTheme(): ThemeMode {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false
  return prefersDark ? 'dark' : 'light'
}

/** 应用主题并同步 DaisyUI、Tailwind 与本地存储 */
export function applyTheme(theme: ThemeMode, persist = true): void {
  currentTheme = theme
  document.documentElement.setAttribute('data-theme', theme)
  // Tailwind 的 dark: 变体依赖 class，保持与 DaisyUI 主题一致
  document.documentElement.classList.toggle('dark', theme === 'dark')
  if (persist) {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  }
  // 同步 Electron 原生窗口边框、菜单等外观
  void window.api?.setNativeTheme?.(theme)
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT))
}

/** 启动时初始化主题：优先用户选择，否则跟随系统 */
export function initTheme(): void {
  const stored = localStorage.getItem(THEME_STORAGE_KEY)
  const theme: ThemeMode = stored === 'light' || stored === 'dark' ? stored : getSystemTheme()
  applyTheme(theme, false)
}

/** 读取当前主题 */
export function getTheme(): ThemeMode {
  return currentTheme
}

/** 在明暗主题之间切换 */
export function toggleTheme(): void {
  applyTheme(currentTheme === 'dark' ? 'light' : 'dark')
}

/** 订阅主题变化，供 useSyncExternalStore 使用 */
export function subscribeTheme(onChange: () => void): () => void {
  const handler = (): void => onChange()
  window.addEventListener(THEME_CHANGE_EVENT, handler)
  return () => window.removeEventListener(THEME_CHANGE_EVENT, handler)
}
