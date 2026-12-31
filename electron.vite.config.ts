import { resolve, join, extname, sep } from 'path'
import { createReadStream, cpSync, existsSync, statSync } from 'node:fs'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

// Vditor 在运行时按 cdn 前缀动态加载资源（图标 / lute / i18n / 主题等），必须随应用一起发布
const vditorDist = resolve('node_modules/vditor/dist')

// 静态资源 MIME 映射，仅覆盖 Vditor 实际会用到的类型
const MIME_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm'
}

/**
 * 为 Vditor 提供运行时资源：
 * - dev：把 /dist/* 请求映射到 node_modules/vditor/dist
 * - build：把该目录复制到渲染层产物目录下，保证 file:// 协议下也能加载
 */
const vditorRuntimeAssets = (): Plugin => {
  let outDir = ''

  return {
    name: 'vditor-runtime-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      // 使用非 post 钩子，确保先于 Vite 内置静态服务命中 Vditor 资源
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0]
        if (!url.startsWith('/dist/')) {
          next()
          return
        }

        const filePath = resolve(vditorDist, url.replace(/^\/dist\//, ''))
        // 防止路径穿越，且只提供真实存在的文件
        if (!filePath.startsWith(vditorDist + sep) || !existsSync(filePath) || !statSync(filePath).isFile()) {
          next()
          return
        }

        res.setHeader('Content-Type', MIME_TYPES[extname(filePath)] ?? 'application/octet-stream')
        createReadStream(filePath).pipe(res)
      })
    },
    closeBundle() {
      // 渲染层构建结束后复制资源，确保 out/renderer/dist 下始终是当前依赖版本的资源
      cpSync(vditorDist, join(outDir, 'dist'), { recursive: true })
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    // 固定开发端口：Vite 默认在端口占用时自动换端口，而 localStorage 按来源隔离，
    // 换端口会导致 AI 提示开关等本地设置看起来被重置。
    // 允许通过 NOVEL_EDITOR_DEV_PORT 临时指定其他端口，仅用于本机 5173 被占用时预览。
    server: {
      port: Number(process.env.NOVEL_EDITOR_DEV_PORT) || 5173,
      strictPort: true
    },
    // 多页面入口：主窗口 index.html + 独立软件设置窗口 settings.html
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          settings: resolve('src/renderer/settings.html')
        }
      }
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), vditorRuntimeAssets()]
  }
})
