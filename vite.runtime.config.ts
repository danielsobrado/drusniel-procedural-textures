import { defineConfig } from 'vite';

export default defineConfig({
  // The runtime is code only. Without this the Lab's models, textures and thumbnails are
  // copied beside it and shipped to every consumer.
  publicDir: false,
  build: {
    outDir: 'dist-runtime',
    emptyOutDir: true,
    lib: {
      entry: { index: 'src/runtime/index.ts', surface: 'src/surface/index.ts', layers: 'src/layers/index.ts', farm: 'src/farm/index.ts' },
      formats: ['es']
    },
    rollupOptions: {
      external: (id) => id === 'three' || id.startsWith('three/'),
      output: {
        chunkFileNames: 'chunks/[name].js',
        // Library builds keep their whitespace by default; it was a sixth of what consumers download.
        minify: { compress: true, mangle: true, codegen: { removeWhitespace: true } }
      }
    }
  }
});
