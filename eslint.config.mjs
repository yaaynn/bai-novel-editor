// ESLint 9 flat config：统一替代 .eslintrc.cjs 与 .eslintignore
import tseslint from '@electron-toolkit/eslint-config-ts'
import prettier from '@electron-toolkit/eslint-config-prettier'
import react from 'eslint-plugin-react'

export default [
  // 构建产物与依赖目录不参与检查
  {
    ignores: ['node_modules/**', 'out/**', 'dist/**', 'src/renderer/dist/**']
  },
  // TypeScript 推荐规则（不含需要类型信息的规则，保持 lint 速度）
  ...tseslint.configs.recommended,
  // React 推荐规则 + 新版 JSX 运行时（无需在作用域内引入 React）
  react.configs.flat.recommended,
  react.configs.flat['jsx-runtime'],
  // Prettier 作为格式化规则接入，避免与代码风格规则冲突
  prettier,
  {
    settings: {
      react: {
        version: 'detect'
      }
    },
    rules: {
      // 项目大量使用 antd 组合式组件，关闭“必须声明 props 类型”的强约束
      'react/prop-types': 'off'
    }
  }
]
