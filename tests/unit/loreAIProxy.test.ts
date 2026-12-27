import { describe, expect, it } from 'vitest'
import {
  buildProxyRules,
  describeProxySettings,
  normalizeProxyAddress,
  parseSystemProxy
} from '../../src/utils/lore-ai-proxy'

describe('AI 代理地址规范化', () => {
  it('缺少协议时按 http 处理并保留端口', () => {
    expect(normalizeProxyAddress('127.0.0.1:7890')).toEqual({
      success: true,
      url: 'http://127.0.0.1:7890'
    })
  })

  it('支持 http、https 与 socks5', () => {
    expect(normalizeProxyAddress('https://proxy.example.com:8443')).toEqual({
      success: true,
      url: 'https://proxy.example.com:8443'
    })
    expect(normalizeProxyAddress('socks5://127.0.0.1:7891')).toEqual({
      success: true,
      url: 'socks5://127.0.0.1:7891'
    })
  })

  it('拒绝不支持的协议、认证信息和路径', () => {
    expect(normalizeProxyAddress('ftp://127.0.0.1:21').success).toBe(false)
    expect(normalizeProxyAddress('http://user:pass@127.0.0.1:7890').success).toBe(false)
    expect(normalizeProxyAddress('http://127.0.0.1:7890/proxy').success).toBe(false)
    expect(normalizeProxyAddress('').success).toBe(false)
  })
})

describe('AI 代理规则生成', () => {
  it('HTTP 代理同时用于 http 与 https', () => {
    expect(buildProxyRules('http://127.0.0.1:7890')).toBe('http=127.0.0.1:7890;https=127.0.0.1:7890')
  })

  it('SOCKS5 使用 socks 规则并补默认端口', () => {
    expect(buildProxyRules('socks5://127.0.0.1')).toBe('socks=socks5://127.0.0.1:1080')
  })
})

describe('系统代理字符串解析', () => {
  it('识别 HTTP 与 SOCKS5 代理', () => {
    expect(parseSystemProxy('PROXY 127.0.0.1:7890')).toEqual({
      proxyUrl: 'http://127.0.0.1:7890',
      direct: false
    })
    expect(parseSystemProxy('SOCKS5 127.0.0.1:7891;DIRECT')).toEqual({
      proxyUrl: 'socks5://127.0.0.1:7891',
      direct: false
    })
  })

  it('DIRECT 或空字符串视为直连', () => {
    expect(parseSystemProxy('DIRECT')).toEqual({ direct: true })
    expect(parseSystemProxy('')).toEqual({ direct: true })
  })
})

describe('代理状态摘要', () => {
  it('区分关闭、跟随系统与自定义', () => {
    expect(
      describeProxySettings({
        enabled: false,
        mode: 'custom',
        url: 'http://127.0.0.1:7890',
        username: '',
        hasPassword: false
      })
    ).toBe('直连')

    expect(
      describeProxySettings({
        enabled: true,
        mode: 'system',
        url: '',
        username: '',
        hasPassword: false
      })
    ).toBe('跟随系统')

    expect(
      describeProxySettings({
        enabled: true,
        mode: 'custom',
        url: 'http://127.0.0.1:7890',
        username: '',
        hasPassword: false
      })
    ).toBe('自定义 · http://127.0.0.1:7890')
  })
})
