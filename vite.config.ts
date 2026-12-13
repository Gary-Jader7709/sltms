/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// GitHub Pages 使用相對路徑 base，可部署於 https://<帳號>.github.io/<repo>/
// SINGLE=1 時輸出單一 HTML 檔（供離線展示 / 線上預覽）
export default defineConfig({
  base: './',
  plugins: [react(), ...(process.env.SINGLE ? [viteSingleFile()] : [])],
  build: { outDir: process.env.SINGLE ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1500 },
  test: { globals: true, environment: 'node', include: ['src/tests/**/*.test.ts'] },
});
