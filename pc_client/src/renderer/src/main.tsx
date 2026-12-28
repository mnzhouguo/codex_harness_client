import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/globals.css'
import './styles/markdown.css'
import './components/work/team.css'
import './components/work/projects.css'
import './components/conversation/conversation.css'

createRoot(document.getElementById('root')!, {
  onUncaughtError(error) {
    console.error('工作台渲染失败', error)
    document.querySelector('#startup strong')!.textContent = '工作台加载失败，请重新加载'
  },
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
