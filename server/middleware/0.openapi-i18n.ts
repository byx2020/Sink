import { defineMiddleware } from 'nitro'
import { getHeader } from 'nitro/h3'

import dictionary from '../i18n/openapi.zh-CN.json' with { type: 'json' }

const DOCS_ROOT = '/_docs'
const OPENAPI_ROUTE = '/_docs/openapi.json'
const SCALAR_ROUTE = '/_docs/scalar'
const SWAGGER_ROUTE = '/_docs/swagger'
const CHINESE_LOCALE = 'zh-CN'
const ENGLISH_LOCALE = 'en'
const HTML_ROUTES = new Set([SCALAR_ROUTE, SWAGGER_ROUTE])

const TRANSLATIONS: Record<string, string> = dictionary.strings
const CHINESE_DOCUMENT_TITLE = dictionary.document.title
const CHINESE_DOCUMENT_DESCRIPTION = dictionary.document.description

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function translateText(value: string): string {
  return TRANSLATIONS[value] ?? value
}

function parseExplicitLocale(
  value: string | null,
): typeof CHINESE_LOCALE | typeof ENGLISH_LOCALE | null {
  const normalized = value?.trim().toLowerCase()
  if (!normalized) return null
  if (normalized === 'zh' || normalized.startsWith('zh-')) return CHINESE_LOCALE
  if (normalized === 'en' || normalized.startsWith('en-')) return ENGLISH_LOCALE
  return null
}

// Picks the highest-priority language from Accept-Language (ties keep the
// header order). Anything that is not Chinese resolves to English so headless
// clients, crawlers and upstream tests keep receiving the original document.
function resolveAcceptLanguage(
  header: string | undefined,
): typeof CHINESE_LOCALE | typeof ENGLISH_LOCALE {
  if (!header) return ENGLISH_LOCALE

  let preferred: { tag: string; quality: number } | null = null
  for (const entry of header.split(',')) {
    const [rawTag, ...parameters] = entry.trim().split(';')
    const tag = rawTag?.trim().toLowerCase()
    if (!tag) continue

    let quality = 1
    for (const parameter of parameters) {
      const [key, value] = parameter.trim().split('=')
      if (key?.trim().toLowerCase() !== 'q') continue
      const parsed = Number.parseFloat(value ?? '')
      if (Number.isFinite(parsed)) quality = parsed
    }
    if (quality <= 0) continue
    if (!preferred || quality > preferred.quality) preferred = { tag, quality }
  }

  if (!preferred) return ENGLISH_LOCALE
  return preferred.tag === 'zh' || preferred.tag.startsWith('zh-') ? CHINESE_LOCALE : ENGLISH_LOCALE
}

function resolveLocale(url: URL, acceptLanguage: string | undefined) {
  const explicit = parseExplicitLocale(url.searchParams.get('lang'))
  if (explicit) return explicit
  return resolveAcceptLanguage(acceptLanguage)
}

function applyLanguageHeaders(headers: Headers, locale: string) {
  headers.set('content-language', locale)
  const vary = headers.get('vary')
  if (!vary) {
    headers.set('vary', 'Accept-Language')
    return
  }
  const values = vary.split(',').map((value) => value.trim().toLowerCase())
  if (!values.includes('accept-language')) headers.set('vary', `${vary}, Accept-Language`)
}

function translateOpenAPIDocument(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => translateOpenAPIDocument(item))
  if (!isRecord(value)) return value

  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    if ((key === 'description' || key === 'summary') && typeof entry === 'string') {
      result[key] = translateText(entry)
      continue
    }
    if (key === 'tags' && Array.isArray(entry)) {
      result[key] = entry.map((tag) => {
        if (typeof tag === 'string') return translateText(tag)
        if (isRecord(tag) && typeof tag.name === 'string') {
          return {
            ...(translateOpenAPIDocument(tag) as Record<string, unknown>),
            name: translateText(tag.name),
          }
        }
        return translateOpenAPIDocument(tag)
      })
      continue
    }
    result[key] = translateOpenAPIDocument(entry)
  }
  return result
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function withQueryParam(path: string, key: string, value: string): string {
  const queryIndex = path.indexOf('?')
  const pathname = queryIndex === -1 ? path : path.slice(0, queryIndex)
  const search = queryIndex === -1 ? '' : path.slice(queryIndex + 1)
  const params = new URLSearchParams(search)
  params.set(key, value)
  return `${pathname}?${params.toString()}`
}

function localizeHtmlHead(html: string): string {
  return html
    .replace(/<html\b([^>]*)>/i, (_match, attributes: string) => {
      const cleaned = attributes.replace(/\slang="[^"]*"/i, '')
      return `<html${cleaned} lang="${CHINESE_LOCALE}">`
    })
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(CHINESE_DOCUMENT_TITLE)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta name="description" content="${escapeHtml(CHINESE_DOCUMENT_DESCRIPTION)}" />`,
    )
}

const SCALAR_CONFIGURATION_PATTERN = /(data-configuration=")([^"]*)(")/

function localizeScalarConfiguration(html: string, locale: string): string {
  return html.replace(
    SCALAR_CONFIGURATION_PATTERN,
    (match, prefix: string, encoded: string, suffix: string) => {
      let configuration: Record<string, unknown>
      try {
        const decoded: unknown = JSON.parse(encoded.replaceAll('&quot;', '"'))
        if (!isRecord(decoded)) return match
        configuration = decoded
      } catch {
        return match
      }

      const endpoint = typeof configuration.url === 'string' ? configuration.url : OPENAPI_ROUTE
      const localizedEndpoint = withQueryParam(endpoint, 'lang', locale)
      configuration.url = localizedEndpoint
      configuration.spec = isRecord(configuration.spec)
        ? { ...configuration.spec, url: localizedEndpoint }
        : { url: localizedEndpoint }

      if (locale === CHINESE_LOCALE) {
        configuration.localization = {
          ...(isRecord(configuration.localization) ? configuration.localization : {}),
          locale: CHINESE_LOCALE,
        }
      }

      return `${prefix}${JSON.stringify(configuration).replaceAll('"', '&quot;')}${suffix}`
    },
  )
}

function localizeHtml(html: string, locale: string, isScalar: boolean, pinLocale: boolean): string {
  let output = html
  if (locale === CHINESE_LOCALE) output = localizeHtmlHead(output)
  if (isScalar && (locale === CHINESE_LOCALE || pinLocale)) {
    output = localizeScalarConfiguration(output, locale)
  }
  return output
}

async function localizeOpenAPIResponse(response: Response, locale: string): Promise<Response> {
  const headers = new Headers(response.headers)
  headers.set('content-type', 'application/json; charset=utf-8')
  headers.delete('content-length')
  applyLanguageHeaders(headers, locale)

  const text = await response.text()
  let body = text
  if (locale === CHINESE_LOCALE && response.ok) {
    try {
      const spec: unknown = JSON.parse(text)
      if (isRecord(spec)) body = JSON.stringify(translateOpenAPIDocument(spec))
    } catch {
      // Leave non-JSON bodies untouched.
    }
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function localizeHtmlResponse(
  response: Response,
  locale: string,
  isScalar: boolean,
  pinLocale: boolean,
): Promise<Response> {
  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok || !contentType.includes('text/html')) return response

  const html = await response.text()
  const headers = new Headers(response.headers)
  headers.set('content-type', 'text/html; charset=utf-8')
  headers.delete('content-length')
  applyLanguageHeaders(headers, locale)

  return new Response(localizeHtml(html, locale, isScalar, pinLocale), {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export default defineMiddleware(async (event, next) => {
  const url = event.url
  const pathname = url.pathname

  if (pathname === DOCS_ROOT || pathname === `${DOCS_ROOT}/`) {
    return new Response(null, {
      status: 302,
      headers: { location: `${SCALAR_ROUTE}${url.search}` },
    })
  }

  if (pathname === `${SCALAR_ROUTE}/` || pathname === `${SWAGGER_ROUTE}/`) {
    return new Response(null, {
      status: 302,
      headers: { location: `${pathname.replace(/\/$/, '')}${url.search}` },
    })
  }

  const isOpenAPI = pathname === OPENAPI_ROUTE
  const isHtmlRoute = HTML_ROUTES.has(pathname)
  if (!isOpenAPI && !isHtmlRoute) return

  const isScalar = pathname === SCALAR_ROUTE
  const locale = resolveLocale(url, getHeader(event, 'accept-language'))
  const pinLocale =
    parseExplicitLocale(url.searchParams.get('lang')) !== null || locale === CHINESE_LOCALE

  const result = await next()

  if (result instanceof Response) {
    if (isOpenAPI) return localizeOpenAPIResponse(result, locale)
    return localizeHtmlResponse(result, locale, isScalar, pinLocale)
  }

  if (isOpenAPI && isRecord(result)) {
    const headers = new Headers({ 'content-type': 'application/json; charset=utf-8' })
    applyLanguageHeaders(headers, locale)
    const body = locale === CHINESE_LOCALE ? translateOpenAPIDocument(result) : result
    return new Response(JSON.stringify(body), { status: 200, headers })
  }

  if (isHtmlRoute && typeof result === 'string') {
    const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' })
    applyLanguageHeaders(headers, locale)
    return new Response(localizeHtml(result, locale, isScalar, pinLocale), { status: 200, headers })
  }

  return result
})
