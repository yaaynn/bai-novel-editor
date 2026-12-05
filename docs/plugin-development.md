# 小说编辑器插件开发文档

本文档介绍如何为小说编辑器编写、安装和调试插件。

插件以独立目录的形式存在，页面运行在沙箱 iframe 中，通过受限的消息接口与编辑器通信。插件不能直接访问编辑器 DOM、`window.api`、Node.js 或 Electron 能力。

> 当前版本是首版插件系统，接口范围有限。后续版本可能增加新的权限与 API，已有接口会尽量保持兼容。

---

## 1. 插件系统概览

一个插件由以下部分组成：

- `plugin.json`：插件清单，声明名称、版本、入口和权限。
- 一个 HTML 入口页面。
- 入口页面引用的 JavaScript、CSS、图片等静态资源。

插件安装后不会自动运行。只有用户在底部工具面板中打开插件时，编辑器才会创建沙箱 iframe 并加载插件页面。

插件可以：

- 读取当前小说章节内容（需要 `editor.read`）。
- 向当前章节插入文本（需要 `editor.insert`）。
- 显示应用内提示（需要 `notify`）。
- 保存插件自己的键值数据（需要 `storage`）。

插件不能：

- 访问工作区文件或任意系统文件。
- 直接访问主应用 DOM 或 `window.api`。
- 发起外部网络请求。
- 使用 Node.js、Electron API 或原生菜单。
- 自动运行后台任务。

---

## 2. 快速开始

### 2.1 插件目录

默认插件目录位于应用数据目录下：

- macOS：`~/Library/Application Support/novel-editor/plugins`
- 其他系统：Electron `userData` 目录下的 `plugins`

首次启动时目录会自动创建。也可以只把插件放在默认目录中，然后通过「插件管理 → 重新扫描」加载。

编辑器也支持外部插件目录：

1. 打开顶部菜单「插件 → 插件管理…」。
2. 点击「添加目录」，选择插件目录。
3. 选择「重新扫描」。
4. 在插件列表中启用并点击「打开」。

外部目录可以是单个插件目录，也可以是包含多个插件子目录的父目录。

### 2.2 最小清单

在插件目录中创建 `plugin.json`：

```json
{
  "id": "com.example.hello",
  "name": "你好插件",
  "version": "1.0.0",
  "description": "一个最小插件示例",
  "entry": "index.html",
  "permissions": []
}
```

同一目录下创建 `index.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>你好插件</title>
  </head>
  <body>
    <h2>你好，小说编辑器</h2>
    <script src="./plugin.js"></script>
  </body>
</html>
```

创建 `plugin.js`：

```js
// 监听宿主初始化消息：保存 token 后即可调用宿主 API
window.addEventListener('message', (event) => {
  if (event.source !== parent) return

  const data = event.data
  if (!data) return

  if (data.type === 'novel-plugin:init') {
    console.log('插件已连接：', data.plugin.name)
  }
})
```

保存后，在插件管理器中点击「重新扫描」，找到「你好插件」并点击「打开」。

---

## 3. 目录结构

推荐的插件结构：

```text
my-plugin/
  plugin.json
  index.html
  plugin.js
  style.css
  assets/
    icon.png
```

要求：

- `plugin.json` 必须位于插件目录根部。
- `entry` 指向的 HTML 必须位于插件目录内。
- 所有资源必须放在插件目录内，不能引用 CDN、外链图片或外部脚本。
- 入口和资源可以使用子目录，例如 `"entry": "pages/index.html"`。

---

## 4. plugin.json 字段说明

| 字段 | 必填 | 类型 | 说明 |
| --- | --- | --- | --- |
| `id` | 是 | string | 插件唯一标识，小写字母/数字开头，允许点、下划线、短横线，长度 3–64 |
| `name` | 是 | string | 显示名称，建议不超过 60 个字符 |
| `version` | 是 | string | 插件版本号，建议不超过 30 个字符 |
| `description` | 否 | string | 简介，建议不超过 200 个字符 |
| `author` | 否 | string | 作者，建议不超过 60 个字符 |
| `entry` | 是 | string | 入口 HTML 的相对路径，不能是绝对路径或包含 `..` |
| `permissions` | 否 | string[] | 申请的权限列表，缺省为空 |

### 4.1 权限

| 权限 | 能力 |
| --- | --- |
| `editor.read` | 读取当前小说章节内容 |
| `editor.insert` | 向当前章节插入文本 |
| `notify` | 显示应用内提示 |
| `storage` | 使用插件独立的键值存储 |

未在清单中声明的权限，对应 API 调用会被宿主拒绝。

### 4.2 校验规则

编辑器扫描插件时会校验：

- `plugin.json` 必须是合法 JSON，且不超过 64 KB。
- `id` 必须符合格式要求，且不能与其他插件重复。
- `entry` 必须存在于插件目录内，不能是绝对路径，不能通过 `..` 或符号链接跳出插件目录。
- `permissions` 中的每一项必须是支持权限，未知权限会导致插件不可用。
- 单个静态资源文件不能超过 20 MB。

清单或入口无效时，插件会出现在管理器中并显示错误，但不能打开。

---

## 5. 运行环境与安全限制

### 5.1 沙箱 iframe

插件页面运行在 `sandbox="allow-scripts"` 的 iframe 中：

- 不允许同源访问，插件无法读取主应用 DOM。
- 不允许表单提交。
- 不允许弹窗、顶层跳转和下载。
- 插件导航到 `app-plugin://` 之外的地址会被主进程拦截。

### 5.2 内容安全策略

插件 HTML 会自动附带 CSP：

- 只允许加载插件自身资源和内联样式/脚本。
- 禁止 `fetch`、XHR、WebSocket 等外部网络连接。
- 禁止外部图片、字体、脚本和样式。
- 禁止 `<object>`、表单提交和 `<base>` 修改。

因此，插件不能依赖 CDN、在线字体或远程接口；需要的数据应随插件一起打包。

### 5.3 资源路径

插件页面通过自定义协议加载：

```text
app-plugin://<插件 id>/<插件目录内的相对路径>
```

相对路径和以 `/` 开头的路径都会解析到插件目录内部。协议会阻止路径穿越和符号链接逃逸。

### 5.4 生命周期

- 打开插件时创建 iframe 和随机通信令牌。
- 关闭插件标签页时 iframe 销毁，未完成请求随页面一起结束。
- 禁用插件会关闭已打开的同名插件标签。
- 插件文件修改后，需要「重新扫描」并重新打开标签才能生效。
- 当前版本没有文件监听热更新。

---

## 6. 宿主通信协议

插件通过 `window.parent.postMessage` 与编辑器通信。由于 iframe 是沙箱且没有同源权限，`targetOrigin` 使用 `'*'`；安全性由来源窗口和随机令牌保证。

### 6.1 初始化

iframe 加载完成后，宿主会向插件发送：

```js
{
  type: 'novel-plugin:init',
  token: '本次打开实例的随机令牌',
  plugin: {
    id: 'com.example.hello',
    name: '你好插件',
    version: '1.0.0',
    permissions: ['notify']
  }
}
```

插件应在页面 `load` 之前注册 `message` 监听器（通常放在入口脚本中同步执行），保存 `token`，并检查 `event.source === parent`。

### 6.2 请求

插件向宿主发送：

```js
{
  type: 'novel-plugin:request',
  token: '初始化消息中的 token',
  requestId: '本次请求的唯一 id',
  method: 'editor.read',
  params: {}
}
```

- `requestId` 用于匹配响应，建议使用时间戳加随机数。
- `method` 必须是支持的 API 名称。
- `params` 是对象，没有参数时传 `{}`。
- 每个请求建议设置超时，避免界面一直等待。

### 6.3 响应

宿主返回：

```js
{
  type: 'novel-plugin:response',
  token: '本次打开实例的随机令牌',
  requestId: '对应请求的 id',
  ok: true,
  result: {}
}
```

失败时：

```js
{
  type: 'novel-plugin:response',
  token: '本次打开实例的随机令牌',
  requestId: '对应请求的 id',
  ok: false,
  error: '错误说明'
}
```

插件应同时校验 `event.source === parent`、`data.type`、`data.token` 和 `requestId`，不要把任意消息当作宿主响应。

---

## 7. API 参考

### 7.1 通用规则

- 所有 API 都是请求/响应模式，没有事件订阅。
- 调用前必须在 `plugin.json` 中声明对应权限。
- 错误通过 `ok: false` 和 `error` 返回，插件应捕获并展示给用户。
- 插件页面自身的 `localStorage` 不可用，请使用 `storage.*` API。

### 7.2 `editor.read`

读取当前活动小说章节。

权限：`editor.read`

请求：

```js
await callHost('editor.read')
```

返回：

```js
{
  hasChapter: true,
  content: '当前章节的完整文本'
}
```

没有打开小说章节时：

```js
{
  hasChapter: false,
  content: ''
}
```

### 7.3 `editor.insert`

向当前活动小说章节插入文本。

权限：`editor.insert`

参数：

```js
{
  text: '要插入的文本'
}
```

返回：

```js
true
```

限制与错误：

- 文本不能为空。
- 文本最大 100 KB。
- 没有打开小说章节时返回错误：`请先打开一个小说章节`。
- 未声明权限时返回错误：`插件未声明 editor.insert 权限`。

### 7.4 `notify`

显示应用内提示。

权限：`notify`

参数：

```js
{
  level: 'info', // info | success | warning | error，缺省为 info
  text: '提示内容'
}
```

返回：

```js
true
```

`text` 超过 500 个字符时会被截断。

### 7.5 `storage.get` / `storage.set` / `storage.remove`

插件独立键值存储。数据按插件 id 隔离，只能保存字符串。

权限：`storage`

读取：

```js
const value = await callHost('storage.get', { key: 'last-used' })
// value 为 string 或 null
```

写入：

```js
await callHost('storage.set', {
  key: 'last-used',
  value: '2026-12-05'
})
```

删除：

```js
await callHost('storage.remove', { key: 'last-used' })
```

限制：

- `key` 长度 1–100。
- 单个值最大 64 KB。
- 每个插件总存储上限 256 KB。
- 只支持字符串值；对象请先 `JSON.stringify`。

### 7.6 限制汇总

| 项目 | 限制 |
| --- | --- |
| 清单文件 | 64 KB |
| 单个静态资源 | 20 MB |
| 插入文本 | 100 KB |
| 提示文本 | 500 字符（超出截断） |
| 存储键 | 100 字符 |
| 单个存储值 | 64 KB |
| 单插件存储总量 | 256 KB |

---

## 8. 完整示例：章节小助手

以下插件可以读取章节字数、插入分隔线、显示提示并记录使用次数。

### 8.1 plugin.json

```json
{
  "id": "com.example.chapter-helper",
  "name": "章节小助手",
  "version": "1.0.0",
  "description": "读取章节、插入分隔线并记录使用次数",
  "author": "example",
  "entry": "index.html",
  "permissions": ["editor.read", "editor.insert", "notify", "storage"]
}
```

### 8.2 index.html

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>章节小助手</title>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <h2>章节小助手</h2>
    <!-- 连接状态与操作结果 -->
    <p id="status">等待连接…</p>

    <!-- 插件功能入口 -->
    <div class="actions">
      <button id="read">读取章节字数</button>
      <button id="insert">插入分隔线</button>
      <button id="notify">显示提示</button>
      <button id="count">记录使用次数</button>
    </div>

    <pre id="output"></pre>

    <!-- 脚本在 body 末尾加载，确保按钮元素已存在 -->
    <script src="./plugin.js"></script>
  </body>
</html>
```

### 8.3 style.css

```css
/* 插件页面基础排版 */
body {
  margin: 0;
  padding: 16px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #334155;
}

h2 {
  margin: 0 0 8px;
  font-size: 16px;
}

p {
  margin: 0 0 12px;
  font-size: 12px;
  color: #64748b;
}

/* 操作按钮区域 */
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

button {
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 6px;
  padding: 6px 10px;
  font-size: 12px;
  cursor: pointer;
}

button:hover {
  border-color: #06b6d4;
  color: #0891b2;
}

/* 输出区域 */
pre {
  margin-top: 12px;
  padding: 10px;
  background: #f8fafc;
  border-radius: 6px;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 260px;
  overflow: auto;
}
```

### 8.4 plugin.js

```js
// 宿主初始化后下发的令牌；每个插件标签页实例都不同
let hostToken = ''
// requestId → Promise 回调，用于匹配异步响应
const pending = new Map()

const statusEl = document.getElementById('status')
const outputEl = document.getElementById('output')

function show(value) {
  outputEl.textContent =
    typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

// 调用宿主 API：发送请求并按 requestId 等待响应
function callHost(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!hostToken) {
      reject(new Error('宿主尚未初始化'))
      return
    }

    const requestId = `${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2)}`

    const timer = setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('请求超时'))
    }, 5000)

    pending.set(requestId, { resolve, reject, timer })

    parent.postMessage(
      {
        type: 'novel-plugin:request',
        token: hostToken,
        requestId,
        method,
        params
      },
      '*'
    )
  })
}

// 接收宿主初始化消息和 API 响应
window.addEventListener('message', (event) => {
  if (event.source !== parent) return

  const data = event.data
  if (!data || typeof data !== 'object') return

  if (data.type === 'novel-plugin:init') {
    hostToken = data.token
    statusEl.textContent = `已连接：${data.plugin.name} v${data.plugin.version}`
    return
  }

  if (data.type === 'novel-plugin:response') {
    if (data.token !== hostToken) return

    const item = pending.get(data.requestId)
    if (!item) return

    clearTimeout(item.timer)
    pending.delete(data.requestId)

    if (data.ok) {
      item.resolve(data.result)
    } else {
      item.reject(new Error(data.error || '宿主调用失败'))
    }
  }
})

// 读取当前章节的字数与开头预览
document.getElementById('read').addEventListener('click', async () => {
  try {
    const result = await callHost('editor.read')
    if (!result.hasChapter) {
      show('当前没有打开小说章节')
      return
    }
    show({
      characters: result.content.length,
      preview: result.content.slice(0, 60)
    })
  } catch (error) {
    show(`读取失败：${error.message}`)
  }
})

// 在正文光标处插入一段分隔文本
document.getElementById('insert').addEventListener('click', async () => {
  try {
    await callHost('editor.insert', {
      text: '\n\n——以上内容由章节小助手插入——\n'
    })
    show('已插入分隔线')
  } catch (error) {
    show(`插入失败：${error.message}`)
  }
})

// 显示一条应用内提示
document.getElementById('notify').addEventListener('click', async () => {
  try {
    await callHost('notify', {
      level: 'success',
      text: '章节小助手运行正常'
    })
    show('提示已发送')
  } catch (error) {
    show(`提示失败：${error.message}`)
  }
})

// 使用插件独立存储记录累计使用次数
document.getElementById('count').addEventListener('click', async () => {
  try {
    const previous = await callHost('storage.get', { key: 'usage-count' })
    const next = Number(previous || 0) + 1
    await callHost('storage.set', {
      key: 'usage-count',
      value: String(next)
    })
    show(`已使用 ${next} 次`)
  } catch (error) {
    show(`记录失败：${error.message}`)
  }
})
```

---

## 9. 调试

### 9.1 打开开发者工具

通过应用菜单「查看 → 开发者工具」打开 Electron DevTools。在 Console 上方的执行上下文选择框中，选择 `app-plugin://...` 对应的 iframe，可以查看插件页面的日志和错误。

### 9.2 查看插件错误

插件管理器中会显示：

- 清单 JSON 错误。
- 入口文件不存在。
- 权限名称非法。
- 插件 id 格式错误。

错误插件不会被打开，也不会出现在底部插件入口中。

### 9.3 修改后重新加载

当前没有热更新。修改插件文件后：

1. 在插件管理器中点击「重新扫描」。
2. 关闭对应插件标签页。
3. 再次点击「打开」。

如果只修改 HTML/JS/CSS 且没有改清单，也可以关闭标签后直接重新打开；但修改权限或入口时建议先重新扫描。

---

## 10. 常见问题

### 插件没有出现在列表里

检查：

- `plugin.json` 是否在插件目录根部。
- JSON 是否合法。
- `id` 是否符合格式。
- 是否与另一个插件使用了相同 `id`。
- 是否点击了「重新扫描」。

### 插件标签页是空白

检查：

- `entry` 是否指向存在的 HTML。
- HTML 引用的脚本路径是否正确。
- DevTools 中是否有 CSP 阻止或脚本报错。
- 是否引用了外部 CDN 资源（首版不允许）。

### 一直提示“宿主尚未初始化”

插件脚本可能在 iframe 加载完成后才注册 `message` 监听器，错过了初始化消息。请把监听器放在脚本顶部同步注册，或关闭标签后重新打开。

### 提示“插件未声明 xxx 权限”

在 `plugin.json` 的 `permissions` 中加入对应权限，重新扫描并重新打开插件。

### 外部请求失败

这是预期行为。首版插件不允许外部网络请求，所有资源和逻辑必须随插件本地打包。

### 插入正文失败

确认当前已经打开一个小说章节，并且插件声明了 `editor.insert` 权限。

### 修改文件后没有生效

关闭插件标签页，重新扫描后再次打开。插件 iframe 不会自动刷新。

---

## 11. 当前限制

首版插件系统暂不提供：

- AI 调用 API。
- 文件系统或工作区文件访问。
- 外部网络请求。
- 剪贴板 API。
- 自定义原生菜单或顶部菜单项。
- 插件热更新和文件监听。
- 插件市场、在线安装和签名验证。
- 同一插件的多个独立实例。

这些能力可能在后续版本中扩展；新增能力会通过新的权限控制。

---

## 12. 安全建议

- 只安装来源可信的插件，安装前尽量检查插件目录中的 HTML/JS/CSS。
- 按最小权限原则声明权限，不需要的权限不要申请。
- 插件代码和资源对插件页面本身是可见的，不要在插件中写入密钥或敏感信息。
- 插件无法访问工作区文件或主应用 DOM，但仍应避免执行来路不明的代码。
- 插件管理器会展示每个插件的权限；启用前请确认权限范围。
- 当前版本没有网络能力；如果未来版本开放网络，应重新评估插件来源和权限。

---

## 13. 版本与兼容性

- `version` 目前用于展示和区分版本，不参与兼容性校验。
- 宿主会校验清单结构、权限名称和入口文件。
- 新增权限或 API 时，旧插件在不声明新权限的情况下仍可继续使用原有能力。
- 如果协议发生不兼容变化，会通过新的文档版本说明。
