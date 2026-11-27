/** @type {import('tailwindcss').Config} */
// 说明：项目 package.json 未声明 "type": "module"，此配置文件使用 CommonJS 以匹配 .js 后缀
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {}
  },
  plugins: [],
  darkMode: 'selector'
}
