import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readFileSync} from 'node:fs';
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

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), purchaseReaderNotices],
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
