import dictionary from '../server/i18n/openapi.zh-CN.json' with { type: 'json' }
import { fetch } from './utils'

type JsonObject = Record<string, any>

const CHINESE_HEADERS = { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' }
const ENGLISH_HEADERS = { 'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8' }

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function fetchOpenAPI(query = '', headers?: HeadersInit): Promise<JsonObject> {
  const response = await fetch(`/_docs/openapi.json${query}`, headers ? { headers } : undefined)
  expect(response.status).toBe(200)
  return (await response.json()) as JsonObject
}

// Mirrors the middleware's view of translatable copy: description/summary
// fields plus operation tags. Used to keep the dictionary in sync with
// upstream API metadata over time.
function collectTranslatableStrings(spec: JsonObject): Set<string> {
  const result = new Set<string>()
  const visit = (value: unknown, key?: string) => {
    if (typeof value === 'string') {
      if (key === 'description' || key === 'summary') result.add(value)
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (key === 'tags' && typeof item === 'string') result.add(item)
        else if (key === 'tags' && isRecord(item) && typeof item.name === 'string') {
          result.add(item.name)
          visit(item, 'tag')
        } else visit(item, key)
      }
      return
    }
    if (!isRecord(value)) return
    for (const [childKey, child] of Object.entries(value)) visit(child, childKey)
  }
  visit(spec)
  return result
}

function parseScalarConfiguration(html: string): JsonObject {
  const match = html.match(/data-configuration="([^"]*)"/)
  if (!match?.[1]) throw new Error('Missing data-configuration attribute')
  return JSON.parse(match[1].replaceAll('&quot;', '"')) as JsonObject
}

describe('/_docs localization', () => {
  it('serves the original English document by default', async () => {
    const spec = await fetchOpenAPI()

    expect(spec.openapi).toBe('3.1.0')
    expect(spec.info?.description).toContain('A Simple / Speedy / Secure Link Shortener')
    expect(spec.components?.securitySchemes?.bearerAuth?.description).toBe(
      'Use SINK_SITE_TOKEN as the bearer token',
    )
    expect(spec.paths?.['/api/link/create']?.post?.tags).toEqual(['API Routes'])
    expect(spec.paths?.['/api/config']?.get?.responses?.['200']?.description).toBe(
      'Public instance configuration',
    )
    expect(spec.components?.schemas?.EditLink?.properties?.password?.description).toContain(
      'empty string clears',
    )
  })

  it('serves the Chinese document for Chinese browsers', async () => {
    const english = await fetchOpenAPI('?lang=en')
    const spec = await fetchOpenAPI('', CHINESE_HEADERS)

    expect(spec.openapi).toBe('3.1.0')
    expect(Object.keys(spec.paths ?? {})).toEqual(Object.keys(english.paths ?? {}))
    expect(spec.components?.schemas?.CreateLink).toBeTruthy()
    expect(spec.info?.description).toContain('短链接服务')
    expect(spec.components?.securitySchemes?.bearerAuth?.description).toBe(
      '使用 SINK_SITE_TOKEN 作为 Bearer 令牌',
    )
    expect(spec.paths?.['/api/link/create']?.post?.tags).toEqual(['API 路由'])
    expect(spec.paths?.['/api/link/create']?.post?.description).toBe('创建新的短链接')
    expect(spec.paths?.['/api/link/create']?.post?.responses?.['200']?.description).toBe('成功')
    expect(spec.paths?.['/api/config']?.get?.responses?.['200']?.description).toBe('公开实例配置')
    expect(spec.components?.schemas?.EditLink?.properties?.password?.description).toBe(
      '链接的访问密码保护。发送空字符串可清除密码；省略则保留已存储的密码。',
    )

    const chineseResponse = await fetch('/_docs/openapi.json', { headers: CHINESE_HEADERS })
    expect(chineseResponse.headers.get('content-language')).toBe('zh-CN')
    expect(chineseResponse.headers.get('vary')).toContain('Accept-Language')
  })

  it('negotiates Accept-Language and honors an explicit lang parameter', async () => {
    const englishByHeader = await fetchOpenAPI('', ENGLISH_HEADERS)
    expect(englishByHeader.components?.securitySchemes?.bearerAuth?.description).toBe(
      'Use SINK_SITE_TOKEN as the bearer token',
    )

    const chineseByHeader = await fetchOpenAPI('', { 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8' })
    expect(chineseByHeader.components?.securitySchemes?.bearerAuth?.description).toBe(
      '使用 SINK_SITE_TOKEN 作为 Bearer 令牌',
    )

    const forcedChinese = await fetchOpenAPI('?lang=zh-CN', ENGLISH_HEADERS)
    expect(forcedChinese.components?.securitySchemes?.bearerAuth?.description).toBe(
      '使用 SINK_SITE_TOKEN 作为 Bearer 令牌',
    )

    const forcedEnglish = await fetchOpenAPI('?lang=en', CHINESE_HEADERS)
    expect(forcedEnglish.components?.securitySchemes?.bearerAuth?.description).toBe(
      'Use SINK_SITE_TOKEN as the bearer token',
    )
  })

  it('keeps the Chinese dictionary in sync with the OpenAPI document', async () => {
    const english = await fetchOpenAPI('?lang=en')
    const chinese = await fetchOpenAPI('?lang=zh-CN')
    const translatable = collectTranslatableStrings(english)
    const translations: Record<string, string> = dictionary.strings

    const missing = [...translatable].filter((text) => !translations[text]?.trim())
    expect(missing, 'add missing Chinese translations to server/i18n/openapi.zh-CN.json').toEqual(
      [],
    )

    const stale = Object.keys(translations).filter((text) => !translatable.has(text))
    expect(stale, 'remove translations for copy that no longer exists upstream').toEqual([])

    const translatedValues = new Set(Object.values(translations))
    const untranslated = [...collectTranslatableStrings(chinese)].filter(
      (text) => !translatedValues.has(text),
    )
    expect(untranslated, 'translatable fields that still contain English').toEqual([])
  })

  it('redirects the docs root to the Scalar reference', async () => {
    const root = await fetch('/_docs?lang=zh-CN', { redirect: 'manual' })
    expect(root.status).toBe(302)
    expect(root.headers.get('location')).toBe('/_docs/scalar?lang=zh-CN')

    const trailing = await fetch('/_docs/', { redirect: 'manual' })
    expect(trailing.status).toBe(302)
    expect(trailing.headers.get('location')).toBe('/_docs/scalar')

    const scalarTrailing = await fetch('/_docs/scalar/', { redirect: 'manual' })
    expect(scalarTrailing.status).toBe(302)
    expect(scalarTrailing.headers.get('location')).toBe('/_docs/scalar')
  })

  it('localizes the Scalar reference page for Chinese browsers', async () => {
    const response = await fetch('/_docs/scalar', { headers: CHINESE_HEADERS })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('content-language')).toBe('zh-CN')
    expect(response.headers.get('vary')).toContain('Accept-Language')
    expect(response.headers.get('x-robots-tag')).toBe('noindex, follow')

    const html = await response.text()
    expect(html).toContain('<html lang="zh-CN">')
    expect(html).toContain('<title>Sink API 文档</title>')
    expect(html).toContain(
      '<meta name="description" content="简单 / 快速 / 安全的短链接服务，带数据分析，100% 运行在 Cloudflare 上。" />',
    )

    const configuration = parseScalarConfiguration(html)
    expect(configuration.route).toBe('/_docs/scalar')
    expect(configuration.localization).toEqual({ locale: 'zh-CN' })
    expect(configuration.url).toBe('/_docs/openapi.json?lang=zh-CN')
    expect(configuration.spec?.url).toBe('/_docs/openapi.json?lang=zh-CN')
  })

  it('keeps the Scalar reference page English for English browsers', async () => {
    const response = await fetch('/_docs/scalar', { headers: ENGLISH_HEADERS })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-language')).toBe('en')
    expect(response.headers.get('vary')).toContain('Accept-Language')

    const html = await response.text()
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('<title>Sink API</title>')

    const configuration = parseScalarConfiguration(html)
    expect(configuration.localization).toBeUndefined()
    expect(configuration.url).toBe('/_docs/openapi.json')
    expect(configuration.spec?.url).toBe('/_docs/openapi.json')
  })

  it('propagates an explicit lang parameter from the Scalar page to the spec', async () => {
    const forcedEnglish = await fetch('/_docs/scalar?lang=en', { headers: CHINESE_HEADERS })
    const englishHtml = await forcedEnglish.text()
    expect(englishHtml).toContain('<html lang="en">')
    const englishConfiguration = parseScalarConfiguration(englishHtml)
    expect(englishConfiguration.localization).toBeUndefined()
    expect(englishConfiguration.url).toBe('/_docs/openapi.json?lang=en')
    expect(englishConfiguration.spec?.url).toBe('/_docs/openapi.json?lang=en')

    const forcedChinese = await fetch('/_docs/scalar?lang=zh-CN', { headers: ENGLISH_HEADERS })
    const chineseHtml = await forcedChinese.text()
    expect(chineseHtml).toContain('<html lang="zh-CN">')
    const chineseConfiguration = parseScalarConfiguration(chineseHtml)
    expect(chineseConfiguration.localization).toEqual({ locale: 'zh-CN' })
    expect(chineseConfiguration.url).toBe('/_docs/openapi.json?lang=zh-CN')
  })

  it('localizes the Swagger page head without changing its UI language', async () => {
    const response = await fetch('/_docs/swagger', { headers: CHINESE_HEADERS })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-language')).toBe('zh-CN')

    const html = await response.text()
    expect(html).toContain('<html lang="zh-CN">')
    expect(html).toContain('<title>Sink API 文档</title>')
    expect(html).toContain('SwaggerUIBundle')
  })
})
