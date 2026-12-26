import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CityLoader } from './CityLoader.tsx'

createRoot(document.getElementById('root')!).render(<StrictMode><CityLoader /></StrictMode>)
