import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  base: './',
  // Avoid an unreplaced Vite dev-client placeholder in environments where
  // automatic browser-console forwarding is detected.
  server: { forwardConsole: false },
  define: { __SERVER_FORWARD_CONSOLE__: 'false' },
});
