import { defineConfig } from '@playwright/test'

// E2E 配置：直接启动 Electron 主进程做冒烟验证
export default defineConfig({
  testDir: './tests/e2e',
  // Electron 实例串行运行，避免多个应用实例争用资源
  fullyParallel: false,
  workers: 1,
  // 首次启动需要等待主进程初始化与窗口渲染
  timeout: 60_000,
  expect: {
    timeout: 20_000
  },
  reporter: 'list'
})
