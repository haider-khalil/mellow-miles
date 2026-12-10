import { defineConfig } from 'vite';
import { cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Static files the game loads by URL at runtime (3D models). Vite serves them from the
// project root in development; this copies them into dist/ for production builds.
const STATIC_PATHS = ['assets', '2016_bugatti_chiron.glb'];

// Skip source downloads: raw vehicle models and the full-size texture JPGs (only the WebP files ship)
const keep = src => {
  const parts = src.split(/[\\/]/);
  return !parts.includes('raw') && !(parts.includes('textures') && parts.includes('src'));
};

function copyStatic() {
  return {
    name: 'mellow-copy-static',
    apply: 'build',
    closeBundle() {
      STATIC_PATHS.forEach(p => {
        if (existsSync(p)) cpSync(p, resolve('dist', p), { recursive: true, filter: keep });
      });
    }
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  server: { port: 5173, open: '/' },
  // Rapier is imported lazily when driving starts. Pre-bundle it at server boot so the dynamic
  // import never triggers an on-demand dependency re-optimization (which reloads the page).
  optimizeDeps: {
    include: ['three', '@dimforge/rapier3d-compat']
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        game: resolve('mellow_miles_3d_lahore_scenic_driving_game_1.html'),
        index: resolve('index.html')
      }
    }
  },
  plugins: [copyStatic()]
});
