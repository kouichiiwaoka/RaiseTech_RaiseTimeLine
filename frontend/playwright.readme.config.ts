import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * ルートREADMEに載せる画像と動画の撮影。テストではないため、E2Eテストとは別の設定にする。
 * 使い方（リポジトリのルートで実行）: scripts/run-e2e.sh --config playwright.readme.config.ts
 * 画像と動画は、run-e2e.sh が表示する一時ディレクトリの readme-media/ に出る。
 */
export default defineConfig({
  ...base,
  testDir: './readme-media',
  timeout: 180_000,
});
