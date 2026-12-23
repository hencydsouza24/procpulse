import {defineConfig} from 'vite';

export default defineConfig({
  resolve: {tsconfigPaths: true},
  // For working on the UI against a running Procpulse: npx vite web
  server: {proxy: {'/api': 'http://127.0.0.1:4000', '/helper.mjs': 'http://127.0.0.1:4000'}},
});
