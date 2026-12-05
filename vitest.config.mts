import { defineConfig } from 'vitest/config'

// 单元测试配置：只覆盖不依赖 Electron / DOM 的纯逻辑，保持运行轻量
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node'
  }
})
