import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Runs the renderer alone in a browser against src/renderer/mock. Never part of a build. */
export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  server: { port: 5199, strictPort: true, open: false }
})
