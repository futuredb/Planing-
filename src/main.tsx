import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './assets/fonts/open-runde.css'
import './index.css'
import App from './App.tsx'
import { StoreProvider } from './store.tsx'
import { Notifications } from './ui/Notifications'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Notifications>
      <StoreProvider><App /></StoreProvider>
    </Notifications>
  </StrictMode>,
)
