import './assets/main.scss'

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { CoreProvider } from './providers/CoreProvider'

import 'allotment/dist/style.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <CoreProvider>
    <React.StrictMode>
      <App />
    </React.StrictMode>
  </CoreProvider>
)
