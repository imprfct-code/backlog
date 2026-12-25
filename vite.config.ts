import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { target: ['es2022', 'safari16'] },
  server: { fs: { deny: ['.env', '.env.*', '**/.git/**', '**/server/**', '**/data/**', '**/.tmp/**', '**/desktop/**', '**/*.{sqlite,key,pem}'] } },
})
