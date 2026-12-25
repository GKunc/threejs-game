import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // GitHub Pages serves the game from a folder (/threejs-game/), Cloudflare from the root.
  base: mode === 'pages' ? './' : '/',
  build: { chunkSizeWarningLimit: 900 },
}));
