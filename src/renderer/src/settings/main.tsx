import React from 'react'
import { createRoot } from 'react-dom/client'
import { AppSettingsWindow } from '../components/AppSettingsWindow'
import '../assets/main.scss'

const container = document.getElementById('root')
if (!container) throw new Error('settings.html 缺少 #root 容器')

createRoot(container).render(
  <React.StrictMode>
    <AppSettingsWindow />
  </React.StrictMode>
)
