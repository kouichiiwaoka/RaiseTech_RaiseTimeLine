import { defineConfig } from '@playwright/test';
import { E2E_INVITE_CODE } from './e2e/invite-code';

/**
 * E2Eテスト（画面、API、DBをつないだ動き）。scripts/run-e2e.sh から実行し、直接は実行しない。
 * run-e2e.sh が使い捨てのDBと一時ディレクトリを用意し、E2E_DB_URL・E2E_TMP_DIRで渡す。
 * 開発用の5175・8082番とDB（raisetimeline）には触れないよう、5185・8092番で起動する。
 */
const dbUrl = process.env.E2E_DB_URL;
const tmpDir = process.env.E2E_TMP_DIR;
if (!dbUrl?.endsWith('/raisetimeline_e2e') || !tmpDir) {
  throw new Error('scripts/run-e2e.sh から実行してください（E2E_DB_URL・E2E_TMP_DIRがありません）');
}

const API_ORIGIN = 'http://127.0.0.1:8092';

export default defineConfig({
  testDir: './e2e',
  // テストごとにユーザーを別々に作るが、M-2は時計を操作するため、1本ずつ順に動かす
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  // trace・動画は残さない。トークンやCookieが入るため
  outputDir: `${tmpDir}/test-results`,
  use: {
    baseURL: 'http://127.0.0.1:5185',
    // ブラウザはダウンロードせず、入っているGoogle Chromeを使う
    channel: 'chrome',
    headless: true,
    trace: 'off',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: [
    {
      command: '../backend/gradlew -p ../backend bootRun --console=plain -q',
      url: `${API_ORIGIN}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        SERVER_PORT: '8092',
        SPRING_DATASOURCE_URL: dbUrl,
        // M-1の「5分を過ぎたら401」を待たずに確かめるため、E2Eだけ期限を5秒にする
        APP_JWT_ACCESSTOKENTTL: '5s',
        // 本番と同じく、招待コードが違えば登録できないことを確かめる
        APP_INVITE_CODE: E2E_INVITE_CODE,
        APP_IMAGES_LOCALDIR: `${tmpDir}/images`,
        LOGGING_FILE_NAME: `${tmpDir}/logs/raisetimeline.log`,
      },
    },
    {
      command: 'npx vite --port 5185 --strictPort',
      url: 'http://127.0.0.1:5185',
      reuseExistingServer: false,
      timeout: 60_000,
      env: { RTL_API_ORIGIN: API_ORIGIN },
    },
  ],
});
