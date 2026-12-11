import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Vite zet standaard `crossorigin` op het script en de stylesheet. Power Pages serveert die bestanden
// vanaf dezelfde site, maar met een privé-site of een sessie-redirect laat Safari (en de ingebouwde
// browser) zo'n CORS-verzoek mislukken en blijft de pagina wit. Zonder het attribuut is het een gewoon
// same-origin verzoek met de sessiecookie.
const zonderCrossorigin = (): Plugin => ({
  name: 'zonder-crossorigin',
  enforce: 'post',
  transformIndexHtml: (html) => html.replace(/\s+crossorigin(=(""|"anonymous"))?/g, ''),
})

export default defineConfig({
  plugins: [react(), zonderCrossorigin()],
  build: {
    outDir: 'dist',
  },
})
