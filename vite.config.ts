import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'path';
import {defineConfig,type Plugin} from 'vite';

const purchaseReaderNotices:Plugin={
  name:'purchase-reader-notices',
  generateBundle() {
    const notices=[
      ['PDF.js','pdfjs-dist/LICENSE'],
      ['Tesseract.js','tesseract.js/LICENSE.md'],
      ['Tesseract.js core and English tessdata','tesseract.js-core/LICENSE'],
      ['Tesseract.js worker dependencies','tesseract.js/dist/worker.min.js.LICENSE.txt'],
    ];
    this.emitFile({type:'asset',fileName:'licenses/purchase-reader.txt',source:notices.map(([name,file])=>
      name+'\n\n'+readFileSync(path.resolve(__dirname,'node_modules',file),'utf8')).join('\n\n')});
  },
};

const fontNotices: Plugin = {
  name: 'bundled-font-notices',
  generateBundle() {
    const fonts = ['@fontsource-variable/oswald', '@fontsource/bebas-neue', '@fontsource-variable/jetbrains-mono',
      '@fontsource-variable/inter', '@fontsource-variable/space-grotesk', '@fontsource-variable/outfit', '@fontsource/poppins'];
    this.emitFile({type:'asset',fileName:'licenses/ui-fonts.txt',source:fonts.map(name =>
      name+'\n\n'+readFileSync(path.resolve(__dirname,'node_modules',name,'LICENSE'),'utf8')).join('\n\n')});
  },
};
const offlineAppShell: Plugin = {
  name: 'offline-app-shell',
  apply: 'build',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      const assets = Object.keys(bundle).filter(file => file.startsWith('assets/')).sort();
      const worker = readFileSync(path.resolve(__dirname, 'public/sw.js'), 'utf8');
      const fingerprint = createHash('sha256').update(worker).update(JSON.stringify(assets));
      for (const file of ['index.html', 'public/manifest.json', 'public/jai-ambey-logo.png', 'public/jai-ambey-portrait.webp']) {
        fingerprint.update(readFileSync(path.resolve(__dirname, file)));
      }
      const buildId = fingerprint.digest('hex').slice(0, 16);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: worker.replace('"development"', JSON.stringify(buildId))
          .replace('/* build assets */ []', JSON.stringify(assets.map(file => '/' + file))),
      });
    },
  },
};

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), purchaseReaderNotices, fontNotices, offlineAppShell],
    worker: {format:'es'},
    build: {
      rollupOptions: {
        output: {
          // The local OCR worker looks up this language model by its fixed name.
          assetFileNames: asset => asset.names.includes("eng.traineddata.gz")
            ? "assets/purchase-ocr/[name][extname]"
            : "assets/[name]-[hash][extname]",
          // Keep stable vendors separate from the eagerly bundled route screens.
          // Earlier versions used lazy screen chunks; this produced a first-tap loading flash.
          // 
          // the per-screen React.lazy splits are real (45 chunks) -- but a clean
          // build still produced a single 1,516 kB entry chunk, because every
          // third-party library was bundled into it alongside App.tsx. Splitting
          // the big, rarely-changing vendors out means a code change no longer
          // invalidates them in the browser/WebView cache, which is what
          // actually costs time on an Android cold start after an app update.
          manualChunks: {
            "vendor-react": ["react", "react-dom"],
            "vendor-supabase": ["@supabase/supabase-js"],
            "vendor-sqlite": ["sql.js"],
            "vendor-icons": ["lucide-react"],
            "vendor-scanner": ["@zxing/browser"],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
