// 本机自有站重定向演练样例服务器（零依赖 Node http）。
//
// 职责：
//   - 按 scenario/chains.json 提供每条链「不同起点 -> 中间跳转 -> 带固定标记静态页」的真实 302 跳转；
//   - 对挑战批次前两条独立链（c01/c02）的起点响应提供演练闸门：
//       manual      ：命中闸门的起点请求挂起，直到 POST /control/release 或切换闸门；
//       rendezvous  ：两个挂起起点都到达后自动一起放行（无人值守也能形成真实重叠）；
//       off         ：不挂起；
//   - 记录全部链请求（起点/中转/落点）的单调时钟与先后顺序，供瀑布核对；
//   - 提供 /control/* 控制与状态接口。
//
// 仅监听 127.0.0.1，演练请求范围就是 chains.json 中这组固定样例。

import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'

const HERE = dirname(fileURLToPath(import.meta.url))
const MANIFEST = JSON.parse(await readFile(join(HERE, 'chains.json'), 'utf8'))
const SITE_ROOT = join(HERE, 'site')
const HOST = MANIFEST.site.host || '127.0.0.1'
const PORT = Number(process.env.SAMPLE_PORT || MANIFEST.site.port || 8123)

const chainsByStart = new Map()
const chainsByHop = new Map()
const chainsByLanding = new Map()
for (const c of MANIFEST.chains) {
  chainsByStart.set(c.startPath, c)
  chainsByHop.set(c.hopPath, c)
  chainsByLanding.set(c.actualLandingPath, c)
  chainsByLanding.set(c.registeredLandingPath, c)
}

// ---------------- 运行态 ----------------
const requestLog = []
let requestSeq = 0
const gate = {
  mode: 'off', // off | manual | rendezvous
  holdKeys: new Set(),
  // key -> { key, req, res, arrivedPerf, arrivedWall, released }
  holders: new Map(),
  arrivalCounts: {},
  gateEvents: [],
}

function logGate(event, detail = {}) {
  gate.gateEvents.push({ seq: gate.gateEvents.length + 1, perfMs: Number(performance.now().toFixed(3)), wall: new Date().toISOString(), event, ...detail })
}

function logChainRequest({ req, chain, hop, pathname }) {
  requestSeq += 1
  const entry = {
    seq: requestSeq,
    perfMs: Number(performance.now().toFixed(3)),
    wall: new Date().toISOString(),
    method: req.method,
    url: `${MANIFEST.site.baseUrl}${pathname}`,
    pathname,
    chainKey: chain?.key ?? null,
    registryId: chain?.registryId ?? null,
    batch: chain?.batch ?? null,
    hop, // start | hop | landing
  }
  requestLog.push(entry)
  return entry
}

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Expose-Headers': 'X-Trace-Chain,X-Trace-Hop,X-Trace-Hops,X-Marker',
    'Timing-Allow-Origin': '*',
    ...extra,
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body)
  res.writeHead(status, corsHeaders({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(payload), ...extraHeaders }))
  res.end(payload)
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > 64 * 1024) {
        reject(new Error('body too large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!data) return resolveBody({})
      try {
        resolveBody(JSON.parse(data))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

function redirect(res, location, chain, hop) {
  const hopsHeader = JSON.stringify([
    `${MANIFEST.site.baseUrl}${chain.startPath}`,
    `${MANIFEST.site.baseUrl}${chain.hopPath}`,
    `${MANIFEST.site.baseUrl}${chain.actualLandingPath}`,
  ])
  res.writeHead(302, corsHeaders({
    Location: location,
    'Cache-Control': 'no-store',
    'X-Trace-Chain': chain.key,
    'X-Trace-Hop': hop,
    'X-Trace-Hops': hopsHeader,
  }))
  res.end()
}

function releaseHolder(holder, reason) {
  if (holder.released) return
  holder.released = true
  gate.holders.delete(holder.key)
  logGate('release', { key: holder.key, reason })
  const chain = MANIFEST.chains.find((c) => c.key === holder.key)
  if (!chain || holder.res.writableEnded) return
  redirect(holder.res, `${MANIFEST.site.baseUrl}${chain.hopPath}`, chain, 'start')
}

function releaseAll(reason) {
  for (const holder of [...gate.holders.values()]) releaseHolder(holder, reason)
}

function gateState() {
  return {
    mode: gate.mode,
    holdKeys: [...gate.holdKeys],
    heldKeys: [...gate.holders.keys()],
    arrivalCounts: { ...gate.arrivalCounts },
    gateEvents: gate.gateEvents.slice(-50),
    requestCount: requestLog.length,
    drillRequestCount: requestLog.filter((r) => r.hop === 'start' || r.hop === 'hop' || r.hop === 'landing').length,
  }
}

// 起点请求命中闸门：挂起直到放行；rendezvous 模式下等齐 holdKeys 中所有键的到达。
function waitAtGate(req, res, chain) {
  gate.arrivalCounts[chain.key] = (gate.arrivalCounts[chain.key] ?? 0) + 1
  const holder = { key: chain.key, req, res, arrivedPerf: performance.now(), arrivedWall: new Date().toISOString(), released: false }
  gate.holders.set(chain.key, holder)
  logGate('arrive-hold', { key: chain.key, arrivalCount: gate.arrivalCounts[chain.key] })

  req.on('close', () => {
    if (!holder.released && gate.holders.get(chain.key) === holder) {
      gate.holders.delete(chain.key)
      logGate('client-abort', { key: chain.key })
    }
  })

  if (gate.mode === 'rendezvous') {
    const allArrived = [...gate.holdKeys].every((k) => (gate.arrivalCounts[k] ?? 0) > 0)
    if (allArrived) {
      logGate('rendezvous-met', { holdKeys: [...gate.holdKeys] })
      // 让两个起点的响应在同一轮事件循环后一起发出，保证浏览器侧看到重叠。
      setImmediate(() => releaseAll('rendezvous-both-arrived'))
    }
  }
  // manual 模式：等待 /control/release 或闸门切换。
}

// ---------------- 静态页 ----------------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }

async function serveStatic(req, res, pathname, chain, hop) {
  let rel = decodeURIComponent(pathname)
  if (rel === '/') rel = '/index.html'
  const filePath = normalize(join(SITE_ROOT, rel))
  if (!filePath.startsWith(SITE_ROOT + sep) && filePath !== SITE_ROOT) {
    return sendJson(res, 403, { error: 'forbidden' })
  }
  try {
    const info = await stat(filePath)
    if (!info.isFile()) return sendJson(res, 404, { error: 'not found', path: pathname })
    const ext = filePath.slice(filePath.lastIndexOf('.'))
    const marker = chain ? (hop === 'landing' ? chain.actualMarker : chain.marker) : null
    const headers = corsHeaders({
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    if (marker) headers['X-Marker'] = marker
    if (chain) {
      headers['X-Trace-Chain'] = chain.key
      headers['X-Trace-Hop'] = 'landing'
      headers['X-Trace-Hops'] = JSON.stringify([
        `${MANIFEST.site.baseUrl}${chain.startPath}`,
        `${MANIFEST.site.baseUrl}${chain.hopPath}`,
        `${MANIFEST.site.baseUrl}${chain.actualLandingPath}`,
      ])
    }
    res.writeHead(200, headers)
    const stream = createReadStream(filePath)
    stream.on('error', () => { if (!res.headersSent) sendJson(res, 500, { error: 'read error' }); else res.end() })
    stream.pipe(res)
  } catch {
    sendJson(res, 404, { error: 'not found', path: pathname })
  }
}

// ---------------- HTTP 服务 ----------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, MANIFEST.site.baseUrl)
  const pathname = url.pathname

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders())
    return res.end()
  }

  // 控制接口
  if (pathname.startsWith('/control/')) {
    try {
      if (pathname === '/control/state' && req.method === 'GET') {
        return sendJson(res, 200, gateState())
      }
      if (pathname === '/control/requests' && req.method === 'GET') {
        return sendJson(res, 200, { baseUrl: MANIFEST.site.baseUrl, requests: requestLog })
      }
      if (pathname === '/control/gate' && req.method === 'POST') {
        const body = await readBody(req)
        const mode = ['off', 'manual', 'rendezvous'].includes(body.mode) ? body.mode : gate.mode
        gate.mode = mode
        if (Array.isArray(body.holdKeys)) gate.holdKeys = new Set(body.holdKeys.filter((k) => MANIFEST.chains.some((c) => c.key === k)))
        logGate('set-mode', { mode, holdKeys: [...gate.holdKeys] })
        if (mode === 'off') releaseAll('gate-off')
        if (mode === 'rendezvous') {
          // 若到达计数已满足（例如重放），立即放行。
          const allArrived = [...gate.holdKeys].every((k) => (gate.arrivalCounts[k] ?? 0) > 0)
          if (allArrived && gate.holders.size > 0) setImmediate(() => releaseAll('rendezvous-already-met'))
        }
        return sendJson(res, 200, gateState())
      }
      if (pathname === '/control/release' && req.method === 'POST') {
        releaseAll('manual-release')
        logGate('manual-release-request')
        return sendJson(res, 200, gateState())
      }
      if (pathname === '/control/reset' && req.method === 'POST') {
        releaseAll('reset')
        requestLog.length = 0
        requestSeq = 0
        gate.arrivalCounts = {}
        gate.gateEvents.length = 0
        gate.mode = 'off'
        gate.holdKeys = new Set()
        logGate('reset')
        return sendJson(res, 200, gateState())
      }
      return sendJson(res, 404, { error: 'unknown control endpoint', path: pathname })
    } catch (e) {
      return sendJson(res, 400, { error: String(e?.message || e) })
    }
  }

  // 链起点
  const startChain = chainsByStart.get(pathname)
  if (startChain && req.method === 'GET') {
    const entry = logChainRequest({ req, chain: startChain, hop: 'start', pathname })
    if (gate.mode !== 'off' && gate.holdKeys.has(startChain.key)) {
      waitAtGate(req, res, startChain)
      // 挂起期间不返回；放行时由 releaseHolder 发 302。
      entry.held = true
      return
    }
    return redirect(res, `${MANIFEST.site.baseUrl}${startChain.hopPath}`, startChain, 'start')
  }

  // 链中转
  const hopChain = chainsByHop.get(pathname)
  if (hopChain && req.method === 'GET') {
    logChainRequest({ req, chain: hopChain, hop: 'hop', pathname })
    return redirect(res, `${MANIFEST.site.baseUrl}${hopChain.actualLandingPath}`, hopChain, 'hop')
  }

  // 落点静态页（/land/*.html），记录 landing 请求
  if (pathname.startsWith('/land/') && req.method === 'GET') {
    const landingChain = chainsByLanding.get(pathname)
    logChainRequest({ req, chain: landingChain ?? null, hop: 'landing', pathname })
    return serveStatic(req, res, pathname, landingChain, 'landing')
  }

  // 样例站首页与其它静态资源
  if (req.method === 'GET') return serveStatic(req, res, pathname, null, null)

  sendJson(res, 405, { error: 'method not allowed' })
})

server.on('clientError', (err, socket) => {
  try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') } catch { /* noop */ }
  console.error('[sample-server] clientError', err.message)
})

server.listen(PORT, HOST, () => {
  console.log(`SAMPLE_SITE_READY http://${HOST}:${PORT} chains=${MANIFEST.chains.length} gateKeys=${MANIFEST.gate.holdKeys.join(',')}`)
})

function shutdown(signal) {
  console.log(`[sample-server] received ${signal}, closing`)
  for (const h of gate.holders.values()) { try { h.res.destroy() } catch { /* noop */ } }
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
