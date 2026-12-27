/**
 * AI 请求的独立网络会话。
 * 使用 Electron 自带 Session，可以原生支持 HTTP/HTTPS、SOCKS5、系统代理与代理认证，
 * 同时把代理影响范围限制在 AI 请求，不影响插件、文件读写和在线更新。
 */
import { net, session } from 'electron'
import type { ClientRequest, Session } from 'electron'
import {
  LORE_AI_DEFAULT_PROXY_TEST_URL,
  buildProxyRules,
  parseSystemProxy
} from '../utils/lore-ai-proxy'
import type {
  LoreAIProxyMode,
  LoreAIProxyResolveResult,
  LoreAIProxyTestResult
} from '../utils/lore-ai'

/** 代理运行时配置：密码只在主进程内存中保留 */
export interface AIProxyRuntimeConfig {
  enabled: boolean
  mode: LoreAIProxyMode
  url: string
  username: string
  password: string
}

/** 主 AI 请求使用的会话分区（内存会话，不落盘） */
const AI_SESSION_PARTITION = 'ai-network'
/** 测试代理使用的独立会话，避免临时切换代理影响正在生成的请求 */
const AI_TEST_SESSION_PARTITION = 'ai-network-test'

/** 各会话当前的代理运行时配置，供代理认证事件读取 */
const sessionConfigs = new WeakMap<Session, AIProxyRuntimeConfig>()

/** 获取主 AI 请求会话 */
function getAISession(): Session {
  return session.fromPartition(AI_SESSION_PARTITION)
}

/** 获取代理测试会话 */
function getTestSession(): Session {
  return session.fromPartition(AI_TEST_SESSION_PARTITION)
}

/**
 * 把代理配置应用到指定会话。
 * 关闭代理时使用 direct，保证与未接入代理前的行为一致。
 */
async function applyProxy(target: Session, config: AIProxyRuntimeConfig): Promise<void> {
  sessionConfigs.set(target, config)

  if (!config.enabled) {
    await target.setProxy({ mode: 'direct' })
    return
  }

  if (config.mode === 'system') {
    await target.setProxy({ mode: 'system' })
    return
  }

  const proxyRules = buildProxyRules(config.url)
  if (!proxyRules) {
    throw new Error('代理地址格式不正确')
  }

  await target.setProxy({
    mode: 'fixed_servers',
    proxyRules,
    // 本地 AI 服务（Ollama / LM Studio）不走代理
    proxyBypassRules: 'localhost;127.0.0.1;[::1]'
  })
}

/** 应用主 AI 请求的代理配置 */
export async function configureAIProxy(config: AIProxyRuntimeConfig): Promise<void> {
  await applyProxy(getAISession(), config)
}

/** 请求头转换为 Electron net.request 需要的普通对象 */
function toHeaderRecord(headers?: HeadersInit): Record<string, string> {
  const record: Record<string, string> = {}
  if (!headers) return record
  new Headers(headers).forEach((value, key) => {
    record[key] = value
  })
  return record
}

/** 写入请求体；AI 请求目前只使用 JSON 字符串 */
function writeRequestBody(request: ClientRequest, body: RequestInit['body']): void {
  if (body === undefined || body === null) {
    request.end()
    return
  }
  if (typeof body === 'string') {
    request.write(body)
    request.end()
    return
  }
  if (body instanceof ArrayBuffer) {
    request.write(Buffer.from(body))
    request.end()
    return
  }
  if (ArrayBuffer.isView(body)) {
    request.write(Buffer.from(body.buffer, body.byteOffset, body.byteLength))
    request.end()
    return
  }
  if (body instanceof URLSearchParams) {
    request.write(body.toString())
    request.end()
    return
  }
  // 不支持 FormData / Blob 等类型；AI 接口只发送 JSON
  request.end()
}

/**
 * 用 net.request 实现 Fetch 兼容请求。
 * 相比 session.fetch，ClientRequest 提供 login 事件，可以处理代理认证。
 */
function requestWithSession(
  targetSession: Session,
  input: string,
  init?: RequestInit
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const request = net.request({
      url: input,
      method: init?.method ?? 'GET',
      headers: toHeaderRecord(init?.headers),
      session: targetSession,
      redirect: 'follow'
    })

    // 代理要求认证时，使用当前会话保存的凭据自动应答
    request.on('login', (authInfo, callback) => {
      if (!authInfo.isProxy) {
        callback()
        return
      }
      const config = sessionConfigs.get(targetSession)
      if (config?.username) {
        callback(config.username, config.password)
        return
      }
      callback()
    })

    request.on('response', (response) => {
      const headers = new Headers()
      // Electron 的类型声明是 string[]，但运行时实际返回 string，这里兼容两种形式
      const rawHeaders = response.headers as unknown as Record<string, string | string[]>
      for (const [key, value] of Object.entries(rawHeaders)) {
        if (Array.isArray(value)) {
          value.forEach((item) => headers.append(key, item))
        } else if (typeof value === 'string') {
          headers.append(key, value)
        }
      }

      // 204 / 304 不允许携带响应体
      if (response.statusCode === 204 || response.statusCode === 304) {
        resolve(new Response(null, { status: response.statusCode, headers }))
        return
      }

      // Electron 的 IncomingMessage 不是 Node Readable，这里手动桥接成 Web Stream
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          response.on('data', (chunk: Buffer) => {
            controller.enqueue(new Uint8Array(chunk))
          })
          response.on('end', () => controller.close())
          response.on('error', (error: Error) => controller.error(error))
        },
        cancel() {
          request.abort()
        }
      })
      resolve(new Response(body, { status: response.statusCode, headers }))
    })

    request.on('error', (error) => {
      if (init?.signal?.aborted) {
        const abortError = new Error('请求已取消')
        abortError.name = 'AbortError'
        reject(abortError)
        return
      }
      reject(error)
    })

    // 调用方取消（超时、用户停止生成）时中断请求
    if (init?.signal) {
      if (init.signal.aborted) {
        request.abort()
        const abortError = new Error('请求已取消')
        abortError.name = 'AbortError'
        reject(abortError)
        return
      }
      init.signal.addEventListener('abort', () => request.abort(), { once: true })
    }

    writeRequestBody(request, init?.body)
  })
}

/** 所有 AI 请求的统一出口，走独立会话以继承代理配置 */
export function aiFetch(input: string, init?: RequestInit): Promise<Response> {
  return requestWithSession(getAISession(), input, init)
}

/** 校验测试目标地址，仅允许 http / https */
function normalizeTestTarget(targetUrl?: string): string {
  const value = targetUrl?.trim() || LORE_AI_DEFAULT_PROXY_TEST_URL
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('测试地址格式不正确')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('测试地址仅支持 http 或 https')
  }
  return parsed.toString()
}

/**
 * 使用独立测试会话验证代理连通性。
 * 即使全局代理关闭，也会按传入配置强制启用，方便保存前先测试。
 */
export async function testAIProxyConnection(
  config: AIProxyRuntimeConfig,
  targetUrl?: string
): Promise<LoreAIProxyTestResult> {
  const target = normalizeTestTarget(targetUrl)
  const testSession = getTestSession()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)
  const startedAt = Date.now()

  try {
    await applyProxy(testSession, { ...config, enabled: true })
    const response = await requestWithSession(testSession, target, {
      method: 'GET',
      signal: controller.signal
    })

    const latencyMs = Date.now() - startedAt
    // 只要拿到了 HTTP 响应，说明代理链路可用；407 表示认证失败，单独提示
    if (response.status === 407) {
      return { success: false, error: '代理认证失败，请检查用户名和密码', status: 407, latencyMs }
    }
    if (response.status >= 500) {
      return {
        success: false,
        error: `代理返回异常状态 ${response.status}`,
        status: response.status,
        latencyMs
      }
    }

    // 主动释放响应体，避免测试请求占用连接
    await response.body?.cancel()
    return { success: true, status: response.status, latencyMs }
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      return { success: false, error: '代理连接超时（10 秒）' }
    }
    return { success: false, error: `代理连接失败：${(error as Error).message}` }
  } finally {
    clearTimeout(timer)
    // 测试结束后恢复直连，避免测试会话残留状态
    try {
      await testSession.setProxy({ mode: 'direct' })
      sessionConfigs.delete(testSession)
    } catch {
      // 清理失败不影响测试结果
    }
  }
}

/**
 * 读取系统代理配置。
 * resolveProxy 需要具体目标地址，默认用 OpenAI 接口域名作为判断依据。
 */
export async function resolveSystemProxy(targetUrl?: string): Promise<LoreAIProxyResolveResult> {
  const target = normalizeTestTarget(targetUrl || 'https://api.openai.com')
  try {
    const raw = await session.defaultSession.resolveProxy(target)
    const parsed = parseSystemProxy(raw)
    return {
      success: true,
      raw,
      direct: parsed.direct,
      proxyUrl: parsed.proxyUrl
    }
  } catch (error) {
    return { success: false, error: `读取系统代理失败：${(error as Error).message}` }
  }
}
