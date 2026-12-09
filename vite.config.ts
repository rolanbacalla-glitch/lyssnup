import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const allowedHosts: true | string[] = process.env.VITE_ALLOWED_HOSTS
  ? process.env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
  : true;

function verluneReleaseManifestPlugin(): Plugin {
  let outDir = '';
  return {
    name: 'verlune-release-manifest',
    apply: 'build',
    configResolved(resolvedConfig) {
      outDir = path.resolve(resolvedConfig.root, resolvedConfig.build.outDir || 'dist');
    },
    closeBundle() {
      if (!outDir || !fs.existsSync(outDir)) return;
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;

      const rawHtml = fs
        .readFileSync(indexPath, 'utf8')
        .replace(/\s*<meta\s+name=["']verlune-release["'][^>]*>\s*/gi, '\n');

      const assetsDir = path.join(outDir, 'assets');
      const assetFiles: string[] = [];
      if (fs.existsSync(assetsDir)) {
        for (const entry of fs.readdirSync(assetsDir)) {
          if (/\.(?:js|mjs|css|wasm)$/i.test(entry)) {
            assetFiles.push(`/assets/${entry}`);
          }
        }
      }
      assetFiles.sort();

      const hasher = crypto.createHash('sha256');
      hasher.update(rawHtml);
      for (const asset of assetFiles) {
        hasher.update('\n');
        hasher.update(asset);
        const fullAssetPath = path.join(outDir, asset.slice(1));
        hasher.update(fs.readFileSync(fullAssetPath));
      }
      const releaseId = hasher.digest('hex').slice(0, 16);

      const metaTag = `    <meta name="verlune-release" content="${releaseId}" />\n`;
      const finalHtml = rawHtml.includes('</head>')
        ? rawHtml.replace('</head>', `${metaTag}  </head>`)
        : `${metaTag}${rawHtml}`;
      fs.writeFileSync(indexPath, finalHtml, 'utf8');

      const manifest = {
        releaseId,
        builtAt: new Date().toISOString(),
        assets: ['/', '/boot-recovery.js', '/manifest.webmanifest', ...assetFiles],
      };
      fs.writeFileSync(
        path.join(outDir, 'release-manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf8'
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), verluneReleaseManifestPlugin()],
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
