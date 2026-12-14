import { defineConfig } from 'vite';
import { attachGame } from './server/index.js';

function attach(server) {
  attachGame(server.httpServer);
}

// Cache the rendering library separately from the game and its balance data.
export default defineConfig({
  plugins: [{
    name: 'breakline-game',
    configureServer: attach,
    configurePreviewServer: attach,
  }],
  build: {
    rollupOptions: {
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
