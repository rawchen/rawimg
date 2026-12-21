import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import './index.css'
import './theme.css'
import App from './App.tsx'
import { initTheme } from './lib/theme'

// 初始化主题（手动优先，否则按时间自动判断），index.html 内联脚本已先行设置，避免闪白
initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
