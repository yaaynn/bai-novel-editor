/**
 * AI 网络代理的共享工具。
 * 这里只放纯函数，方便渲染层展示和单元测试；实际代理配置由主进程应用。
 */
import type { LoreAIProxySettings } from './lore-ai'

/** 测试代理连通性时使用的轻量地址 */
export const LORE_AI_DEFAULT_PROXY_TEST_URL = 'https://www.gstatic.com/generate_204'

/** 支持的代理协议 */
const PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:'])

/** 各协议的默认端口 */
const DEFAULT_PORTS: Record<string, string> = {
  'http:': '80',
  'https:': '443',
  'socks5:': '1080'
}

/** 代理地址规范化结果 */
export type NormalizeProxyAddressResult =
  | { success: true; url: string }
  | { success: false; error: string }

/**
 * 规范化用户填写的代理地址。
 * - 缺少协议时按 http 处理
 * - 只允许 http / https / socks5
 * - 认证信息必须填在独立字段，避免密码出现在地址中
 */
export function normalizeProxyAddress(input: string): NormalizeProxyAddressResult {
  const trimmed = typeof input === 'string' ? input.trim() : ''
  if (!trimmed) return { success: false, error: '代理地址不能为空' }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`

  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return { success: false, error: '代理地址格式不正确' }
  }

  if (!PROXY_PROTOCOLS.has(parsed.protocol)) {
    return { success: false, error: '仅支持 http、https 或 socks5 代理' }
  }
  if (!parsed.hostname) {
    return { success: false, error: '代理地址缺少主机名' }
  }
  if (parsed.username || parsed.password) {
    return { success: false, error: '请在用户名和密码栏填写代理认证信息' }
  }
  // 代理地址只允许协议、主机和端口，避免误填接口路径
  // socks5 等非特殊协议解析出的 pathname 可能是空字符串
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    return { success: false, error: '代理地址只包含协议、主机和端口' }
  }

  return { success: true, url: `${parsed.protocol}//${parsed.host}` }
}

/** 取代理主机与端口；未显式填写端口时使用协议默认端口 */
export function getProxyHostPort(proxyUrl: string): string | null {
  try {
    const parsed = new URL(proxyUrl)
    if (!PROXY_PROTOCOLS.has(parsed.protocol) || !parsed.hostname) return null
    return `${parsed.hostname}:${parsed.port || DEFAULT_PORTS[parsed.protocol] || ''}`
  } catch {
    return null
  }
}

/**
 * 生成 Chromium 的 proxyRules 字符串。
 * HTTP/HTTPS 代理同时用于 http 与 https 请求；socks5 单独声明。
 */
export function buildProxyRules(proxyUrl: string): string | null {
  const hostPort = getProxyHostPort(proxyUrl)
  if (!hostPort) return null

  if (proxyUrl.startsWith('socks5://')) {
    return `socks=socks5://${hostPort}`
  }
  return `http=${hostPort};https=${hostPort}`
}

/** 系统代理字符串的解析结果 */
export interface ParsedSystemProxy {
  /** 可填入自定义地址框的代理 URL */
  proxyUrl?: string
  /** 系统是否处于直连状态 */
  direct: boolean
}

/**
 * 解析 session.resolveProxy() 返回的代理字符串。
 * 常见格式：DIRECT、PROXY host:port、SOCKS5 host:port、HTTPS host:port。
 * 多条规则时取第一条可用代理。
 */
export function parseSystemProxy(raw: string): ParsedSystemProxy {
  const entries = (typeof raw === 'string' ? raw : '')
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)

  for (const entry of entries) {
    const [type, address] = entry.split(/\s+/, 2)
    if (!type || !address) continue

    const protocol = type.toUpperCase()
    const withScheme =
      protocol === 'SOCKS5' || protocol === 'SOCKS'
        ? `socks5://${address}`
        : protocol === 'HTTPS'
          ? `https://${address}`
          : protocol === 'PROXY' || protocol === 'HTTP'
            ? `http://${address}`
            : ''

    if (!withScheme) continue
    const normalized = normalizeProxyAddress(withScheme)
    if (normalized.success) {
      return { proxyUrl: normalized.url, direct: false }
    }
  }

  // 没有可用代理规则（包括纯 DIRECT）时按直连处理
  return { direct: true }
}

/** 生成设置面板里的代理状态摘要 */
export function describeProxySettings(proxy: LoreAIProxySettings): string {
  if (!proxy.enabled) return '直连'
  if (proxy.mode === 'system') return '跟随系统'
  return proxy.url ? `自定义 · ${proxy.url}` : '自定义 · 未配置地址'
}
