/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// ポートはCLAUDE.md「ローカル環境のポート」。/apiはSpring Bootへ中継し、画面とAPIを同じオリジンに見せる。
// E2Eテスト（scripts/run-e2e.sh）だけ、中継先をRTL_API_ORIGINで8092番へ向け、画面は--portで5185番にする。
const apiOrigin = process.env.RTL_API_ORIGIN ?? 'http://127.0.0.1:8082';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': apiOrigin,
    },
  },
  test: {
    environment: 'jsdom',
    // e2e/はPlaywrightで動かすため、Vitestの対象から外す
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    // カバレッジは報告を見るだけで、下限による失敗にはしない（operations/testing-rules.md 第3章）
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx', 'src/**/*.d.ts'],
      reporter: ['text', 'html'],
      reportsDirectory: './coverage',
    },
  },
});
