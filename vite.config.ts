import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' keeps the build portable: GitHub Pages project sites, custom
// domains and local file previews all resolve assets correctly.
export default defineConfig({
  base: './',
  plugins: [react()],
});
