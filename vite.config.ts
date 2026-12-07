import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const allowedHosts = process.env.VITE_ALLOWED_HOSTS
  ? process.env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
  : ['localhost', '127.0.0.1'];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules\/(react|react-dom|scheduler)\//,
              priority: 25,
            },
            {
              name: 'vendor-motion',
              test: /node_modules\/framer-motion\//,
              priority: 20,
            },
            {
              name: 'vendor-icons',
              test: /node_modules\/lucide-react\//,
              priority: 20,
            },
            {
              name: 'vendor-pocketbase',
              test: /node_modules\/pocketbase\//,
              priority: 20,
            },
            {
              name: 'vendor-sentry',
              test: /node_modules\/@sentry\//,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
