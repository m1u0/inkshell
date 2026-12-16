import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/tokens.css'
import './styles/app.css'
import './styles/excalidraw-skin.css'

createRoot(document.getElementById('root')!).render(<App />)
