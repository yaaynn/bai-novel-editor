import './assets/main.scss'

import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { CoreProvider } from './providers/CoreProvider'
import { PluginProvider } from './providers/PluginProvider'
import { ThemeProvider } from './providers/ThemeProvider'
import { UpdateNotifier } from './components/UpdateNotifier'
import { ToastHost } from './components/notifications'
import { initTheme } from './theme'

import 'allotment/dist/style.css'

// 在 React 渲染前应用主题，避免首屏闪烁
initTheme()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <CoreProvider>
    <ThemeProvider>
      <StrictMode>
        <PluginProvider>
          <App />
          <UpdateNotifier />
          <ToastHost />
        </PluginProvider>
      </StrictMode>
    </ThemeProvider>
  </CoreProvider>
)
