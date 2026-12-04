import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import './styles.css'
import App from './App'
import { loadKatex } from './components/ai-companion/katex-loader'

// The test page shows equations in every question, so start fetching the KaTeX chunk at once,
// in parallel with the first render. (The website loads it only when Cly first shows math.)
loadKatex().catch(() => undefined)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
