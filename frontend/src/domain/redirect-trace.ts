import type { ScenarioChainDetail } from '@/data/redirect-scenario.generated'

// 批量追踪的真实请求引擎：在生产页面里用 fetch 实际访问本机样例链，
// 跟随 302 到静态标记页，核对 response.url（确切落点）与页面固定标记。
// 这里不产生任何模拟时间线；没有真实请求成功就不可能得到 match。

export interface TraceHopRecord {
  url: string
  kind: 'start' | 'redirect' | 'landing'
  status: number
}

export type TraceVerdict = 'match' | 'mismatch' | 'error'

export interface ChainTraceResult {
  chainKey: string
  registryId: number
  batchKey: string
  docId: string
  articleTitle: string
  entryKind: string
  entryLabel: string
  startUrl: string
  expectedLanding: string
  expectedMarker: string
  actualLanding: string | null
  actualMarker: string | null
  markerFound: boolean
  hops: TraceHopRecord[]
  verdict: TraceVerdict
  reason?: string
  startedAt: number
  durationMs: number
  httpStatus: number | null
}

const TRACE_TIMEOUT_MS = 30_000

function extractMarker(html: string): string | null {
  const tagged = html.match(/data-marker="([^"]+)"/)
  if (tagged) return tagged[1]
  const labeled = html.match(/固定标记[：:]\s*<code[^>]*>([A-Za-z0-9_-]+)<\/code>/)
  if (labeled) return labeled[1]
  const plain = html.match(/固定标记[：:]\s*([A-Za-z0-9_-]+)/)
  return plain?.[1] ?? null
}

function parseHopsHeader(header: string | null, fallbackFinal: string): TraceHopRecord[] {
  if (!header) {
    return [{ url: fallbackFinal, kind: 'landing', status: 0 }]
  }
  try {
    const urls = JSON.parse(header) as string[]
    return urls.map((url, index) => ({
      url,
      kind: index === 0 ? 'start' : index === urls.length - 1 ? 'landing' : 'redirect',
      status: 302,
    }))
  } catch {
    return [{ url: fallbackFinal, kind: 'landing', status: 0 }]
  }
}

export async function traceChain(detail: ScenarioChainDetail): Promise<ChainTraceResult> {
  const startedAt = performance.now()
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), TRACE_TIMEOUT_MS)

  const base: ChainTraceResult = {
    chainKey: detail.key,
    registryId: detail.registryId,
    batchKey: detail.batch,
    docId: detail.docId,
    articleTitle: detail.articleTitle,
    entryKind: detail.entryKind,
    entryLabel: detail.entryLabel,
    startUrl: detail.startUrl,
    expectedLanding: detail.registeredLandingUrl,
    expectedMarker: detail.marker,
    actualLanding: null,
    actualMarker: null,
    markerFound: false,
    hops: [],
    verdict: 'error',
    startedAt: Date.now(),
    durationMs: 0,
    httpStatus: null,
  }

  try {
    // cache: 'no-store' + 核验侧 CDP Network.setCacheDisabled，双重保证不走缓存。
    const response = await fetch(detail.startUrl, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    })
    base.httpStatus = response.status
    const html = await response.text()
    // fetch 跟随重定向后，response.url 即浏览器视角的最终确切落点。
    const actualLanding = response.url || detail.actualLandingUrl
    const actualMarker = extractMarker(html)
    const hops = parseHopsHeader(response.headers.get('x-trace-hops'), actualLanding)

    base.actualLanding = actualLanding
    base.actualMarker = actualMarker
    base.markerFound = Boolean(actualMarker)
    base.hops = hops
    base.durationMs = Math.round((performance.now() - startedAt) * 100) / 100

    const landingOk = actualLanding === detail.registeredLandingUrl
    const markerOk = actualMarker === detail.marker
    if (response.ok && landingOk && markerOk) {
      base.verdict = 'match'
    } else {
      base.verdict = 'mismatch'
      const reasons: string[] = []
      if (!response.ok) reasons.push(`最终响应状态 ${response.status}`)
      if (!landingOk) reasons.push(`落点不一致：登记 ${detail.registeredLandingUrl}，实际 ${actualLanding}`)
      if (!markerOk) {
        reasons.push(
          actualMarker
            ? `固定标记不一致：登记 ${detail.marker}，实际 ${actualMarker}`
            : `落点页未找到固定标记 ${detail.marker}`,
        )
      }
      base.reason = reasons.join('；')
    }
    return base
  } catch (error) {
    base.durationMs = Math.round((performance.now() - startedAt) * 100) / 100
    base.verdict = 'error'
    base.reason = error instanceof DOMException && error.name === 'AbortError'
      ? '追踪超时（起点闸门未放行或样例站不可达）'
      : `真实请求失败：${error instanceof Error ? error.message : String(error)}`
    return base
  } finally {
    window.clearTimeout(timer)
  }
}
