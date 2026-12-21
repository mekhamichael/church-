import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
export default defineConfig({
  plugins: [react(), legacy({
    targets: ['chrome 61'],
    modernPolyfills: ['es.array.flat-map', 'es.object.from-entries'],
  })],
  base: './',
  // Avoid an unreplaced Vite dev-client placeholder in environments where
  // automatic browser-console forwarding is detected.
  server: { forwardConsole: false },
  define: { __SERVER_FORWARD_CONSOLE__: 'false' },
});
