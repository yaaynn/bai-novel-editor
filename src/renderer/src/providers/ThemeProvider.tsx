import { useSyncExternalStore, type JSX, type ReactNode } from 'react'
import { ConfigProvider, theme as antdTheme } from 'antd'
import { getTheme, subscribeTheme } from '../theme'

interface ThemeProviderProps {
  children: ReactNode
}

/**
 * 让 antd 组件跟随 DaisyUI 的明暗主题。
 * 渐进迁移期间 antd 与 DaisyUI 共存，这里保证两套组件库在同一主题下不冲突。
 */
export const ThemeProvider = ({ children }: ThemeProviderProps): JSX.Element => {
  const current = useSyncExternalStore(subscribeTheme, getTheme, getTheme)

  return (
    <ConfigProvider
      theme={{
        algorithm: current === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: current === 'dark' ? '#818cf8' : '#6366f1',
          colorBgContainer: current === 'dark' ? '#1f2937' : '#ffffff',
          colorBgElevated: current === 'dark' ? '#1f2937' : '#ffffff',
          colorBorder: current === 'dark' ? 'rgba(148, 163, 184, 0.18)' : '#e2e8f0',
          borderRadius: 10
        }
      }}
    >
      {children}
    </ConfigProvider>
  )
}
