import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 900,
    // Two games, two pages: Star Monks at / and Hay Bale Grand Prix at /race/.
    rolldownOptions: { input: ['index.html', 'race/index.html'] },
  },
});
