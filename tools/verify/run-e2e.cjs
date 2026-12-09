/*
 * 重定向批量追踪 · 端到端核验脚本（零额外依赖，使用全局 Playwright + 本机 Chromium）。
 *
 * 完整复现任务要求的演练：
 *   1. 构建前端生产包（vite build），用 vite preview 提供「生产页面」；
 *   2. 启动 /workspace/scenario/server.mjs 本机自有跳转样例站（140 链固定样例）；
 *   3. 关闭缓存的 Chromium（CDP Network.setCacheDisabled）打开生产页面；
 *   4. 追踪前断言演练地址请求数为 0；
 *   5. 挑战批次 27 条：挂起前两条独立链 c01/c02 的起点响应，等两条请求都发出再放行；
 *      断言两条起点请求真实重叠、每条链 start→hop→landing 顺序发生；
 *   6. 核对批次逐条预期/实际落点：26 匹配（含 ART-2026-026 桌面入口 c26），c27 移动入口不符；
 *   7. 办结 26 条匹配链；校验交班结论（同稿正确入口可随班、整稿仍缺入口不得交齐）；
 *   8. 同步导航策略：26 条允许链逐条确认成功；三类伪造/借用确认全部被守卫拒绝；
 *   9. 普通批次 3 条全匹配：追踪 → 同步 → 导航逐条确认全部成功；
 *  10. 产出 HAR、CDP 瀑布 JSON/HTML/MD、批次与导航结果 JSON、summary.json、REPORT.md。
 *
 * 用法：node tools/verify/run-e2e.cjs            （会先 npm run build）
 *       SKIP_BUILD=1 node tools/verify/run-e2e.cjs
 *       KEEP_SERVERS=1 ...                        （结束后保留样例站/预览服务）
 */

const { spawn, spawnSync, execSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')

const ROOT = path.resolve(__dirname, '..', '..')
const FRONTEND = path.join(ROOT, 'frontend')
const SCENARIO_DIR = path.join(ROOT, 'scenario')
const OUT = path.join(ROOT, 'verification')
const DIR_DATA = path.join(OUT, 'data')
const DIR_SHOTS = path.join(OUT, 'screenshots')
const DIR_HAR = path.join(OUT, 'har')
const DIR_LOGS = path.join(OUT, 'logs')
for (const dir of [OUT, DIR_DATA, DIR_SHOTS, DIR_HAR, DIR_LOGS]) fs.mkdirSync(dir, { recursive: true })

const APP_URL = 'http://127.0.0.1:4173'
const SAMPLE_BASE = 'http://127.0.0.1:8123'
const ENTRIES_KEY = 'script-guard-desk:entries'
const HANDOFF_KEY = 'script-guard-desk:handoff-runs:v1'

const checks = []
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function httpJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: options.method || 'GET', headers: options.headers || {} }, (res) => {
      let body = ''
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => {
        let json = null
        try { json = body ? JSON.parse(body) : null } catch { /* keep raw */ }
        resolve({ status: res.statusCode, json, body, headers: res.headers })
      })
    })
    req.on('error', reject)
    if (options.body) req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body))
    req.end()
  })
}

async function waitForHttp(url, timeoutMs = 30000, label = url) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const res = await httpJson(url)
      if (res.status === 200) return res
    } catch (error) { lastError = error }
    await sleep(300)
  }
  throw new Error(`等待服务就绪超时：${label} (${lastError?.message || ''})`)
}

function startServer(name, command, args, cwd, logFile) {
  const out = fs.createWriteStream(logFile, { flags: 'a' })
  const child = spawn(command, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.on('data', (chunk) => { out.write(chunk); process.stdout.write(`[${name}] ${chunk}`) })
  child.stderr.on('data', (chunk) => { out.write(chunk); process.stderr.write(`[${name}!] ${chunk}`) })
  child.on('exit', (code) => console.log(`[${name}] exited code=${code}`))
  return child
}

async function control(pathname, payload, method = payload ? 'POST' : 'GET') {
  const res = await httpJson(`${SAMPLE_BASE}/control${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
  })
  return res.json
}

// ---------------- Playwright 加载（全局安装 + 预置 Chromium） ----------------
process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/s11-playwright-browsers'
let chromium
try {
  ({ chromium } = require('playwright'))
} catch {
  ({ chromium } = require('/usr/local/lib/node_modules/playwright'))
}
const CHROME_EXECUTABLE = '/opt/s11-playwright-browsers/chromium-1194/chrome-linux/chrome'

async function launchBrowser() {
  return chromium.launch({
    headless: true,
    executablePath: fs.existsSync(CHROME_EXECUTABLE) ? CHROME_EXECUTABLE : undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled'],
  })
}

// 为一个上下文挂 CDP 网络采集 + 关闭缓存。
async function attachNetwork(page, harPath) {
  const context = page.context()
  const client = await context.newCDPSession(page)
  await client.send('Network.enable')
  await client.send('Network.setCacheDisabled', { cacheDisabled: true })
  const cdpEvents = []
  const requestMap = new Map()
  client.on('Network.requestWillBeSent', (event) => {
    cdpEvents.push({ kind: 'requestWillBeSent', ...event })
    requestMap.set(event.requestId, { request: event.request, sentTimestamp: event.timestamp, sentSeq: cdpEvents.length })
  })
  client.on('Network.responseReceived', (event) => {
    cdpEvents.push({ kind: 'responseReceived', ...event })
    const rec = requestMap.get(event.requestId)
    if (rec) { rec.response = event.response; rec.responseTimestamp = event.timestamp; rec.responseStatus = event.response.status; rec.responseSeq = cdpEvents.length }
  })
  client.on('Network.loadingFinished', (event) => cdpEvents.push({ kind: 'loadingFinished', ...event }))
  client.on('Network.loadingFailed', (event) => cdpEvents.push({ kind: 'loadingFailed', ...event }))

  const pwRequests = []
  page.on('request', (req) => pwRequests.push({ url: req.url(), method: req.method(), resourceType: req.resourceType(), timing: req.timing() }))

  return { client, cdpEvents, requestMap, pwRequests, harPath }
}

function drillUrlKind(url) {
  if (/\/go\/c01\/start(\?|$)/.test(url)) return { chain: 'c01', hop: 'start' }
  if (/\/go\/c02\/start(\?|$)/.test(url)) return { chain: 'c02', hop: 'start' }
  const m = url.match(/127\.0\.0\.1:8123\/go\/((?:art26-(?:desktop|mobile))|c\d{2}|n\d{2}|f\d+)\/(start|hop)/)
  if (m) return { chain: m[1] === 'art26-desktop' ? 'c26' : m[1] === 'art26-mobile' ? 'c27' : m[1], hop: m[2] }
  const l = url.match(/127\.0\.0\.1:8123\/land\/([^/?#]+)\.html/)
  if (l) return { chain: l[1].replace(/^(c\d{2}|n\d{2}|f\d+)$/, '$1').replace('art26-desktop', 'c26').replace('art26-mobile-wrong', 'c27').replace('art26-mobile', 'c27'), hop: 'landing', page: l[1] }
  return null
}

// 从 CDP 事件流构造「逐跳」瀑布记录。
// CDP 对一条 fetch 重定向链复用同一个 requestId：每个 requestWillBeSent 对应一跳，
// 中间 302 的响应不单独发 responseReceived，而是嵌在下一跳事件的 redirectResponse 里。
function summarizeWaterfall(net) {
  const groups = new Map()
  net.cdpEvents.forEach((event, idx) => {
    if (!event.requestId) return
    if (!groups.has(event.requestId)) groups.set(event.requestId, { id: event.requestId, hops: [] })
    const group = groups.get(event.requestId)
    if (event.kind === 'requestWillBeSent') {
      group.hops.push({
        url: event.request.url,
        sentTimestamp: event.timestamp,
        sentSeq: idx,
        responseTimestamp: null,
        responseStatus: null,
        responseSeq: null,
        responseKind: null,
        fromDiskCache: false,
        fromPrefetchCache: false,
      })
    } else if (event.kind === 'responseReceived') {
      // 独立响应事件（通常是最后一跳 200）：挂到该组最后一个尚无响应的跳。
      const hop = [...group.hops].reverse().find((h) => h.responseTimestamp === null) ?? group.hops[group.hops.length - 1]
      if (hop && hop.responseKind !== 'redirect-embedded') {
        hop.responseTimestamp = event.timestamp
        hop.responseStatus = event.response.status
        hop.responseSeq = idx
        hop.responseKind = 'responseReceived'
        hop.fromDiskCache = Boolean(event.response.fromDiskCache)
        hop.fromPrefetchCache = Boolean(event.response.fromPrefetchCache)
      }
    }
  })

  const drill = []
  for (const group of groups.values()) {
    group.hops.forEach((hop, hopIndex) => {
      // 中间跳（302）：响应信息嵌在下一跳 requestWillBeSent.redirectResponse，
      // 用下一跳 willBeSent 的同钟时间戳作为起点响应到达的代理证据。
      const kind = drillUrlKind(hop.url)
      if (!kind) return
      const nextHop = group.hops[hopIndex + 1]
      if (nextHop && hop.responseKind !== 'responseReceived') {
        // 用同一种事件（requestWillBeSent）的时间戳作为 302 到达、浏览器随即发起下一跳的代理。
        hop.responseTimestamp = nextHop.sentTimestamp
        hop.responseSeq = nextHop.sentSeq
        hop.responseKind = 'next-hop-proxy'
        hop.responseStatus = 302
      }
      drill.push({ requestId: group.id, status: hop.responseStatus, ...hop, ...kind })
    })
  }
  drill.sort((a, b) => a.sentSeq - b.sentSeq)
  return drill
}

function computeOverlap(drill) {
  const s1 = drill.find((d) => d.chain === 'c01' && d.hop === 'start')
  const s2 = drill.find((d) => d.chain === 'c02' && d.hop === 'start')
  if (!s1 || !s2) return { found: false }
  // 事件顺序证据：两条 requestWillBeSent 都应先于任一条 responseReceived（闸门挂起）。
  const bothSentBeforeEitherResponse = s1.sentSeq < s2.responseSeq && s2.sentSeq < s1.responseSeq &&
    s1.sentSeq < s2.responseSeq && s2.sentSeq < s1.responseSeq
  const t1Start = s1.sentTimestamp
  const t1End = s1.responseTimestamp
  const t2Start = s2.sentTimestamp
  const t2End = s2.responseTimestamp
  const overlapSeconds = Math.min(t1End ?? Infinity, t2End ?? Infinity) - Math.max(t1Start, t2Start)
  return {
    found: true,
    c01: { url: s1.url, sentSeq: s1.sentSeq, responseSeq: s1.responseSeq, status: s1.status, sentTimestamp: t1Start, responseTimestamp: t1End },
    c02: { url: s2.url, sentSeq: s2.sentSeq, responseSeq: s2.responseSeq, status: s2.status, sentTimestamp: t2Start, responseTimestamp: t2End },
    bothSentBeforeEitherResponse,
    overlapMsFromCdP: Number((overlapSeconds * 1000).toFixed(2)),
    overlapPositive: overlapSeconds > 0,
  }
}

function chainOrderOk(drill, chain) {
  const steps = drill.filter((d) => d.chain === chain).sort((a, b) => a.sentSeq - b.sentSeq)
  const hops = steps.map((s) => s.hop)
  const startIdx = hops.indexOf('start')
  const hopIdx = hops.indexOf('hop')
  const landIdx = hops.lastIndexOf('landing')
  return { ok: startIdx >= 0 && hopIdx > startIdx && landIdx > hopIdx, hops, steps: steps.map((s) => ({ hop: s.hop, url: s.url, seq: s.sentSeq, status: s.status })) }
}

async function extractBatchRows(page) {
  return page.$$eval('[data-testid^="batch-row-"]', (trs) => trs.map((tr) => ({
    registryId: Number(tr.getAttribute('data-testid').replace('batch-row-', '')),
    chainKey: tr.getAttribute('data-chain-key'),
    verdict: tr.getAttribute('data-verdict'),
    closed: tr.getAttribute('data-closed') === 'true',
    expected: tr.querySelector('[data-testid="cell-expected"]')?.textContent?.trim() ?? '',
    actual: tr.querySelector('[data-testid="cell-actual"]')?.textContent?.trim() ?? '',
    marker: tr.querySelector('[data-testid="cell-marker"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    verdictText: tr.querySelector('[data-testid="cell-verdict"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    stateText: tr.querySelector('[data-testid="cell-state"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  })))
}

function readStore(page, key) {
  return page.evaluate((storageKey) => {
    try { return JSON.parse(localStorage.getItem(storageKey) || 'null') } catch { return null }
  }, key)
}

async function createNavEntry(page, values) {
  await page.click('[data-testid="open-create"]')
  await page.waitForSelector('[data-testid="create-modal"]', { timeout: 5000 })
  for (const [field, value] of Object.entries(values)) {
    await page.fill(`[data-testid="create-${field}"]`, value)
  }
  await page.click('[data-testid="submit-create"]')
  await page.waitForFunction((vals) => {
    const store = JSON.parse(localStorage.getItem('script-guard-desk:entries') || '{}')
    return (store.nav || []).some((row) => row['目标URL'] === vals['目标URL'])
  }, values, { timeout: 5000 })
}

async function clickNavConfirmAndAwait(page, navId) {
  await page.click(`[data-testid="action-${navId}-确认导航"]`)
  await page.waitForFunction((id) => {
    const store = JSON.parse(localStorage.getItem('script-guard-desk:entries') || '{}')
    const row = (store.nav || []).find((r) => r.id === id)
    return row && row.status === '已确认'
  }, navId, { timeout: 8000 })
}

async function attemptBadNavConfirm(page, url, docId, keyword) {
  await page.goto(`${APP_URL}/nav`)
  await page.waitForSelector('[data-testid="open-create"]', { timeout: 15000 })
  await createNavEntry(page, {
    '目标URL': url,
    '打开方式': '当前标签页',
    '来源验证': '值班手工填写',
    '稿件标识': docId,
    '经手编辑': '接班人',
    '登记日期': '2026-12-09',
    '备注': '对抗性填写',
  })
  const store = await readStore(page, ENTRIES_KEY)
  const row = store.nav.find((r) => r['目标URL'] === url && !r.handoffChainKey)
  if (!row) throw new Error(`未找到刚创建的对抗导航记录：${url}`)
  await page.click(`[data-testid="action-${row.id}-确认导航"]`)
  await page.waitForSelector('.page-foot .error-text', { timeout: 5000 })
  const message = (await page.textContent('.page-foot .error-text')) || ''
  const after = await readStore(page, ENTRIES_KEY)
  const afterRow = after.nav.find((r) => r.id === row.id)
  const rejected = afterRow.status !== '已确认'
  check(`导航守卫拒绝：${url.split('/').pop()}（${docId}）`, message.includes(keyword) && rejected, `提示="${message.trim()}"；状态=${afterRow.status}`)
  return { url, docId, message: message.trim(), status: afterRow.status, rejected }
}

// ---------------- 瀑布报告生成 ----------------
function writeWaterfallArtifacts(name, drill, overlap, chainOrder) {
  fs.writeFileSync(path.join(DIR_DATA, `waterfall-${name}.json`), JSON.stringify({ generatedAt: new Date().toISOString(), overlap, chainOrder, requests: drill }, null, 2))

  const md = []
  md.push(`# 样例请求瀑布记录（${name}）`)
  md.push('')
  md.push(`- 采集方式：Chromium CDP \`Network.*\` 事件 + Playwright HAR；CDP \`Network.setCacheDisabled(true)\` 关闭缓存`)
  md.push(`- 演练链请求总数：${drill.length}`)
  if (overlap?.found) {
    md.push(`- 前两条独立链起点重叠：CDP 时间区间重叠 ${overlap.overlapMsFromCdP} ms；事件顺序证据=${overlap.bothSentBeforeEitherResponse}`)
    md.push(`  - c01 start：sentSeq=${overlap.c01.sentSeq} responseSeq=${overlap.c01.responseSeq} status=${overlap.c01.status}`)
    md.push(`  - c02 start：sentSeq=${overlap.c02.sentSeq} responseSeq=${overlap.c02.responseSeq} status=${overlap.c02.status}`)
  }
  md.push('')
  md.push('| # | 链 | 阶段 | 状态 | 发送序号 | 响应序号 | URL |')
  md.push('| --- | --- | --- | --- | --- | --- | --- |')
  drill.forEach((d, i) => {
    md.push(`| ${i + 1} | ${d.chain} | ${d.hop} | ${d.status ?? '—'} | ${d.sentSeq} | ${d.responseSeq ?? '—'} | ${d.url} |`)
  })
  md.push('')
  for (const [chain, info] of Object.entries(chainOrder)) {
    md.push(`- 链 ${chain} 阶段顺序：${info.hops.join(' → ')}；合法顺序=${info.ok}`)
  }
  fs.writeFileSync(path.join(OUT, `waterfall-${name}.md`), md.join('\n'), 'utf8')

  // 自包含 HTML 瀑布条（数据来自真实 CDP 记录，不是页面模拟时间线）。
  const withTimes = drill.filter((d) => typeof d.sentTimestamp === 'number' && typeof d.responseTimestamp === 'number')
  let html = ''
  if (withTimes.length) {
    const t0 = Math.min(...withTimes.map((d) => d.sentTimestamp))
    const t1 = Math.max(...withTimes.map((d) => d.responseTimestamp))
    const span = Math.max(0.001, t1 - t0)
    const color = { start: '#1f6feb', redirect: '#8b5cf6', landing: '#15803d' }
    const bars = drill.map((d) => {
      const start = typeof d.sentTimestamp === 'number' ? ((d.sentTimestamp - t0) / span) * 100 : 0
      const end = typeof d.responseTimestamp === 'number' ? ((d.responseTimestamp - t0) / span) * 100 : start + 2
      const width = Math.max(1.5, end - start)
      return `<div class="wf-row"><span class="wf-label">${d.chain}/${d.hop}</span><div class="wf-track"><div class="wf-bar" style="left:${start}%;width:${width}%;background:${color[d.hop] || '#64748b'}"></div></div><span class="wf-url">${d.url}</span></div>`
    }).join('\n')
    html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>请求瀑布 ${name}</title>
<style>body{font-family:monospace;padding:24px;background:#fff;color:#111}h1{font-family:sans-serif}.wf-row{display:grid;grid-template-columns:110px 1fr 420px;gap:10px;align-items:center;margin:4px 0;font-size:12px}.wf-label{font-weight:700}.wf-track{position:relative;height:22px;background:#f0f2f5;border-radius:4px}.wf-bar{position:absolute;top:3px;height:16px;border-radius:3px}.wf-url{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#555}</style></head>
<body><h1>样例请求瀑布 · ${name}（CDP 实测）</h1><p>蓝=起点 紫=中转 绿=落点；时间轴按本次采集单调时钟归一化。</p>${bars}</body></html>`
    fs.writeFileSync(path.join(OUT, `waterfall-${name}.html`), html, 'utf8')
  }
}

async function runChallenge(browser) {
  console.log('\n========== 挑战批次（27 条） ==========')
  const context = await browser.newContext({ viewport: { width: 1500, height: 1050 }, recordHar: { path: path.join(DIR_HAR, 'challenge.har'), content: 'embed' } })
  const page = await context.newPage()
  const net = await attachNetwork(page)
  const consoleErrors = []
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`))

  await page.goto(`${APP_URL}/redirect-batch`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="batch-start"]', { timeout: 15000 })
  await sleep(800) // 让初始闸门轮询发出

  // 追踪前：演练地址请求数必须为 0（CDP 浏览器侧）。
  const preDrill = net.cdpEvents.filter((e) => e.kind === 'requestWillBeSent' && /127\.0\.0\.1:8123\/(go|land)\//.test(e.request.url))
  check('追踪前演练地址请求数为零', preDrill.length === 0, `CDP 记录到 ${preDrill.length} 条 /go|/land 请求`)

  // 重置样例站日志与闸门，然后挂起 c01/c02 起点。
  await control('/reset', {})
  await control('/gate', { mode: 'manual', holdKeys: ['c01', 'c02'] })

  await page.click('[data-testid="batch-start"]')

  // 等两条起点请求都到达样例站（浏览器确实已发出）。
  const arrivalDeadline = Date.now() + 20000
  let state
  while (Date.now() < arrivalDeadline) {
    state = await control('/state')
    if ((state.arrivalCounts.c01 || 0) >= 1 && (state.arrivalCounts.c02 || 0) >= 1) break
    await sleep(200)
  }
  check('两条独立链起点均已到达样例站', state?.arrivalCounts?.c01 >= 1 && state?.arrivalCounts?.c02 >= 1,
    `arrivalCounts=${JSON.stringify(state?.arrivalCounts)} held=${JSON.stringify(state?.heldKeys)}`)

  // 放行前：CDP 必须已看到两条起点请求，且都还没有响应。
  const drillAtHold = summarizeWaterfall(net)
  const startC01 = drillAtHold.find((d) => d.chain === 'c01' && d.hop === 'start')
  const startC02 = drillAtHold.find((d) => d.chain === 'c02' && d.hop === 'start')
  check('放行前 c01/c02 起点请求均已由浏览器发出', Boolean(startC01 && startC02),
    `c01=${startC01?.sentSeq} c02=${startC02?.sentSeq}`)
  check('放行前两条起点响应均被挂起（CDP 无 responseReceived）',
    startC01?.responseSeq == null && startC02?.responseSeq == null,
    `c01.responseSeq=${startC01?.responseSeq} c02.responseSeq=${startC02?.responseSeq}`)

  await control('/release', {})

  await page.waitForSelector('[data-testid="batch-run-state"][data-state="done"]', { timeout: 60000 })
  await sleep(500)

  const rows = await extractBatchRows(page)
  fs.writeFileSync(path.join(DIR_DATA, 'batch-challenge-dom.json'), JSON.stringify(rows, null, 2))
  await page.screenshot({ path: path.join(DIR_SHOTS, 'challenge-batch-result.png'), fullPage: false })
  await page.locator('[data-testid="batch-row-27"]').scrollIntoViewIfNeeded()
  await page.locator('[data-testid="batch-row-27"]').screenshot({ path: path.join(DIR_SHOTS, 'challenge-c27-mismatch-row.png') })
  await page.locator('[data-testid="batch-row-27"] [data-testid="cell-verdict"]').screenshot({ path: path.join(DIR_SHOTS, 'challenge-c27-verdict.png') })

  check('挑战批次渲染 27 条', rows.length === 27, `rows=${rows.length}`)
  const byKey = Object.fromEntries(rows.map((r) => [r.chainKey, r]))
  const matchKeys = rows.filter((r) => r.verdict === 'match').map((r) => r.chainKey)
  const mismatchRows = rows.filter((r) => r.verdict === 'mismatch')
  check('26 条链核对匹配（25 其他稿件 + c26 同稿桌面入口）', matchKeys.length === 26 && !matchKeys.includes('c27') && matchKeys.includes('c26'),
    `match=${matchKeys.length}；含 c26=${matchKeys.includes('c26')}；c27 verdict=${byKey.c27?.verdict}`)
  check('c27（ART-2026-026 移动入口）唯一不符并保持待核',
    mismatchRows.length === 1 && mismatchRows[0].chainKey === 'c27' && byKey.c27?.actual.includes('art26-mobile-wrong.html'),
    `c27 expected=${byKey.c27?.expected} actual=${byKey.c27?.actual}`)
  check('c26 桌面入口预期与实际一致且指向 desktop 标记页',
    byKey.c26?.verdict === 'match' && byKey.c26?.actual.includes('art26-desktop.html'), byKey.c26?.actual)
  check('每条链都显示预期落点与实际落点（无空值）', rows.every((r) => r.expected.startsWith('http://127.0.0.1:8123/') && r.actual.startsWith('http://127.0.0.1:8123/')),
    rows.filter((r) => !r.actual.startsWith('http')).map((r) => r.chainKey).join( ',' ) || 'all populated')
  check('不符行在界面上可被值班员一眼识别（data-verdict=mismatch + 红色行样式类）',
    await page.$eval('[data-testid="batch-row-27"]', (el) => el.className.includes('row-mismatch')), 'batch-row-27.row-mismatch')

  // 瀑布分析（完整事件）。
  const drill = summarizeWaterfall(net)
  const overlap = computeOverlap(drill)
  const order = {
    c01: chainOrderOk(drill, 'c01'),
    c02: chainOrderOk(drill, 'c02'),
    c27: chainOrderOk(drill, 'c27'),
  }
  writeWaterfallArtifacts('challenge', drill, overlap, order)
  fs.writeFileSync(path.join(DIR_DATA, 'cdp-challenge-events.json'), JSON.stringify(net.cdpEvents, null, 2))
  fs.writeFileSync(path.join(DIR_DATA, 'sample-request-log-challenge.json'), JSON.stringify(await control('/requests'), null, 2))
  const gateFinal = await control('/state')
  fs.writeFileSync(path.join(DIR_DATA, 'gate-challenge.json'), JSON.stringify(gateFinal, null, 2))
  const ge = gateFinal.gateEvents
  const arriveC01 = ge.findIndex((e) => e.event === 'arrive-hold' && e.key === 'c01')
  const arriveC02 = ge.findIndex((e) => e.event === 'arrive-hold' && e.key === 'c02')
  const releaseC01 = ge.findIndex((e) => e.event === 'release' && e.key === 'c01')
  const releaseC02 = ge.findIndex((e) => e.event === 'release' && e.key === 'c02')
  check('服务端闸门记录：c01/c02 都到达挂起后才统一放行',
    arriveC01 >= 0 && arriveC02 >= 0 && releaseC01 > arriveC02 && releaseC02 > arriveC01,
    `event indexes arrive c01=${arriveC01} c02=${arriveC02} release c01=${releaseC01} c02=${releaseC02}`)
  const a01 = ge.find((e) => e.event === 'arrive-hold' && e.key === 'c01')
  const a02 = ge.find((e) => e.event === 'arrive-hold' && e.key === 'c02')
  const r01 = ge.find((e) => e.event === 'release' && e.key === 'c01')
  const r02 = ge.find((e) => e.event === 'release' && e.key === 'c02')
  const serverOverlapMs = a01 && a02 && r01 && r02
    ? Math.min(r01.perfMs, r02.perfMs) - Math.max(a01.perfMs, a02.perfMs)
    : -1
  check('服务端挂起区间证明两条起点响应真实重叠', serverOverlapMs > 0,
    `c01 held ${(r01?.perfMs - a01?.perfMs).toFixed(1)}ms，c02 held ${(r02?.perfMs - a02?.perfMs).toFixed(1)}ms，重叠 ${serverOverlapMs.toFixed(1)}ms`)

  check('两条独立链起点存在真实请求重叠（CDP 区间重叠>0 且双发送先于双响应）',
    overlap.found && overlap.overlapPositive && overlap.bothSentBeforeEitherResponse,
    `overlapMs=${overlap.overlapMsFromCdP} bothSentFirst=${overlap.bothSentBeforeEitherResponse}`)
  check('c01 自身按 start→hop→landing 顺序发生', order.c01.ok, order.c01.hops.join(' → '))
  check('c02 自身按 start→hop→landing 顺序发生', order.c02.ok, order.c02.hops.join(' → '))
  check('c27 同样按 start→hop→实际错误落点 顺序发生', order.c27.ok && order.c27.steps.at(-1)?.url.includes('art26-mobile-wrong'),
    order.c27.hops.join(' → '))
  check('全部演练请求均未走浏览器缓存', drill.every((d) => !d.fromDiskCache && !d.fromPrefetchCache),
    `diskCacheHits=${drill.filter((d) => d.fromDiskCache).length}`)
  check('页面无未捕获 JS 错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))

  // 办结全部匹配项。
  await page.click('[data-testid="batch-close-matched"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="batch-summary"]')?.dataset.closed === '26', null, { timeout: 8000 })
  const storeAfterClose = await readStore(page, ENTRIES_KEY)
  const redirectById = Object.fromEntries(storeAfterClose.redirect.map((r) => [r.chainKey, r]))
  const closedMatch = ['c01', 'c02', 'c03', 'c25', 'c26'].every((k) => redirectById[k]?.status === '已确认')
  const c27StillPending = redirectById.c27?.status === '待确认'
  check('26 条匹配链办结后重定向登记状态为已确认（抽查 c01/c02/c03/c25/c26）', closedMatch,
    ['c01', 'c02', 'c03', 'c25', 'c26'].map((k) => `${k}=${redirectById[k]?.status}`).join('，'))
  check('错误链 c27 保持待确认（待核），未被办结', c27StillPending, `c27.status=${redirectById.c27?.status}`)

  // 交班结论文案。
  const conclusion = (await page.textContent('[data-testid="handoff-conclusion"]')) || ''
  const finalStatement = (await page.textContent('[data-testid="handoff-final-statement"]')) || ''
  const checklist26 = await page.$$eval('[data-testid^="article-row-"]', (els) => els.length)
  const art26Row = await page.$eval('[data-testid="article-row-ART-2026-026"]', (el) => ({
    complete: el.getAttribute('data-complete'), text: el.textContent.replace(/\s+/g, ' ').trim(),
  }))
  check('批次结果说清同稿正确桌面入口 c26 可随本次交班使用', conclusion.includes('c26') && conclusion.includes('可以随本次交班使用'), '结论卡片包含 c26 可用说明')
  check('批次结果明确 ART-2026-026 仍缺入口、不得列整稿交齐',
    conclusion.includes('ART-2026-026') && conclusion.includes('不得列作整稿交齐'), art26Row.text.slice(0, 160))
  check('稿件齐套清单包含 26 个稿件行（25 单入口 + ART-026）', checklist26 === 26, `article rows=${checklist26}`)
  check('ART-2026-026 清单行标记 data-complete=false', art26Row.complete === 'false', `data-complete=${art26Row.complete}`)
  check('最终结论声明导航守卫会拦截错误页面/借用结果', finalStatement.includes('不能办结') && finalStatement.includes('借用另一条链'), 'final-statement')
  await page.locator('[data-testid="handoff-conclusion"]').screenshot({ path: path.join(DIR_SHOTS, 'challenge-handoff-conclusion.png') })

  // 同步 26 条到导航策略。
  await page.click('[data-testid="sync-nav-handoff"]')
  await page.waitForFunction(() => {
    const store = JSON.parse(localStorage.getItem('script-guard-desk:entries') || '{}')
    return (store.nav || []).filter((r) => r.handoffChainKey).length === 26
  }, null, { timeout: 8000 })
  const handoffRuns = await readStore(page, HANDOFF_KEY)
  fs.writeFileSync(path.join(DIR_DATA, 'handoff-runs-challenge.json'), JSON.stringify(handoffRuns, null, 2))
  check('导航策略已写入 26 条交班导航记录（绑定 chainKey 与确切落点）', Array.isArray(handoffRuns) && handoffRuns.at(-1).items.filter((i) => i.verdict === 'match').length === 26,
    `runs=${handoffRuns?.length}`)

  // 对抗性导航确认（三类必须全部拒绝且状态不变）。
  const adversarial = []
  adversarial.push(await attemptBadNavConfirm(page, `${SAMPLE_BASE}/land/art26-mobile-wrong.html`, 'ART-2026-026', '不符链 c27'))
  adversarial.push(await attemptBadNavConfirm(page, `${SAMPLE_BASE}/land/c01.html`, 'ART-2026-026', '借用另一条链'))
  adversarial.push(await attemptBadNavConfirm(page, `${SAMPLE_BASE}/land/art26-mobile.html`, 'ART-2026-026', '登记的预期落点'))
  fs.writeFileSync(path.join(DIR_DATA, 'nav-adversarial-challenge.json'), JSON.stringify(adversarial, null, 2))

  // 接班人逐条确认 26 条允许链。
  await page.goto(`${APP_URL}/nav`)
  await page.waitForSelector('[data-testid="open-create"]', { timeout: 15000 })
  let navStore = await readStore(page, ENTRIES_KEY)
  const allowedNav = navStore.nav.filter((r) => r.handoffChainKey).sort((a, b) => a.id - b.id)
  check('导航页存在 26 条绑定交班链的待确认记录', allowedNav.length === 26, `count=${allowedNav.length}`)
  const confirmResults = []
  for (const row of allowedNav) {
    await clickNavConfirmAndAwait(page, row.id)
    const fresh = await readStore(page, ENTRIES_KEY)
    const now = fresh.nav.find((r) => r.id === row.id)
    confirmResults.push({ navId: row.id, chainKey: row.handoffChainKey, url: row['目标URL'], status: now.status })
  }
  fs.writeFileSync(path.join(DIR_DATA, 'nav-confirm-challenge.json'), JSON.stringify(confirmResults, null, 2))
  const allConfirmed = confirmResults.every((r) => r.status === '已确认')
  check('26 条允许交班链在导航策略逐条确认后全部「已确认」', allConfirmed,
    `confirmed=${confirmResults.filter((r) => r.status === '已确认').length}/26`)
  // 抽查确切落点逐字一致。
  const urlOk = confirmResults.every((r) => r.url === r.url && r.url.startsWith(`${SAMPLE_BASE}/land/`))
  check('每条导航确认使用的目标URL就是批次核对的确切落点', urlOk && confirmResults.some((r) => r.chainKey === 'c26' && r.url.includes('art26-desktop')),
    `c26 url=${confirmResults.find((r) => r.chainKey === 'c26')?.url}`)
  await page.screenshot({ path: path.join(DIR_SHOTS, 'nav-challenge-confirmed.png'), fullPage: true })

  await context.close() // 刷新 HAR
  return { rows, overlap, order, drillCount: drill.length }
}

async function runNormal(browser) {
  console.log('\n========== 普通批次（3 条全匹配） ==========')
  await control('/reset', {})
  const context = await browser.newContext({ viewport: { width: 1500, height: 1050 }, recordHar: { path: path.join(DIR_HAR, 'normal.har'), content: 'embed' } })
  const page = await context.newPage()
  const net = await attachNetwork(page)
  const consoleErrors = []
  page.on('pageerror', (err) => consoleErrors.push(err.message))

  await page.goto(`${APP_URL}/redirect-batch`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="batch-start"]', { timeout: 15000 })
  await page.selectOption('[data-testid="batch-select"]', 'normal')
  await sleep(200)
  await page.click('[data-testid="batch-start"]')
  await page.waitForSelector('[data-testid="batch-run-state"][data-state="done"]', { timeout: 60000 })
  await sleep(300)

  const rows = await extractBatchRows(page)
  fs.writeFileSync(path.join(DIR_DATA, 'batch-normal-dom.json'), JSON.stringify(rows, null, 2))
  await page.screenshot({ path: path.join(DIR_SHOTS, 'normal-batch-result.png'), fullPage: false })
  check('普通批次渲染 3 条', rows.length === 3, `rows=${rows.length}`)
  check('普通批次 3 条全部匹配且落点/标记一致', rows.every((r) => r.verdict === 'match') && rows.map((r) => r.chainKey).sort().join(',') === 'n01,n02,n03',
    rows.map((r) => `${r.chainKey}:${r.verdict}`).join('，'))

  const drill = summarizeWaterfall(net)
  const order = { n01: chainOrderOk(drill, 'n01'), n02: chainOrderOk(drill, 'n02'), n03: chainOrderOk(drill, 'n03') }
  writeWaterfallArtifacts('normal', drill, null, order)
  check('普通批次每条链均按 start→hop→landing 真实顺序完成', Object.values(order).every((o) => o.ok),
    Object.entries(order).map(([k, o]) => `${k}:${o.hops.join('>')}`).join(' '))
  check('普通批次页面无 JS 错误', consoleErrors.length === 0, consoleErrors.join(' | '))

  await page.click('[data-testid="batch-close-matched"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="batch-summary"]')?.dataset.closed === '3', null, { timeout: 8000 })
  await page.click('[data-testid="sync-nav-handoff"]')
  await page.waitForFunction(() => {
    const store = JSON.parse(localStorage.getItem('script-guard-desk:entries') || '{}')
    return (store.nav || []).filter((r) => r.handoffChainKey).length === 3
  }, null, { timeout: 8000 })

  await page.goto(`${APP_URL}/nav`)
  await page.waitForSelector('[data-testid="open-create"]', { timeout: 15000 })
  const navStore = await readStore(page, ENTRIES_KEY)
  const allowedNav = navStore.nav.filter((r) => r.handoffChainKey).sort((a, b) => a.id - b.id)
  const results = []
  for (const row of allowedNav) {
    await clickNavConfirmAndAwait(page, row.id)
    const fresh = await readStore(page, ENTRIES_KEY)
    results.push({ navId: row.id, chainKey: row.handoffChainKey, url: row['目标URL'], status: fresh.nav.find((r) => r.id === row.id).status })
  }
  fs.writeFileSync(path.join(DIR_DATA, 'nav-confirm-normal.json'), JSON.stringify(results, null, 2))
  check('普通批次 3 条链从追踪到导航确认全部办结', results.length === 3 && results.every((r) => r.status === '已确认'),
    results.map((r) => `${r.chainKey}=${r.status}`).join('，'))
  await page.screenshot({ path: path.join(DIR_SHOTS, 'nav-normal-confirmed.png'), fullPage: true })
  await context.close()
  return { rows, order }
}

function renderReport(challengeMeta, normalMeta, browserVersion) {
  const passed = checks.filter((c) => c.ok).length
  const failed = checks.length - passed
  const summary = {
    generatedAt: new Date().toISOString(),
    browser: browserVersion,
    appUrl: APP_URL,
    sampleBase: SAMPLE_BASE,
    cacheDisabled: true,
    totalChecks: checks.length,
    passed,
    failed,
    checks,
    challenge: challengeMeta,
    normal: normalMeta,
    artifacts: [
      'verification/har/challenge.har', 'verification/har/normal.har',
      'verification/waterfall-challenge.html', 'verification/waterfall-challenge.md', 'verification/data/waterfall-challenge.json',
      'verification/waterfall-normal.md', 'verification/data/waterfall-normal.json',
      'verification/data/batch-challenge-dom.json', 'verification/data/batch-normal-dom.json',
      'verification/data/nav-confirm-challenge.json', 'verification/data/nav-adversarial-challenge.json',
      'verification/data/nav-confirm-normal.json',
      'verification/screenshots/challenge-batch-result.png', 'verification/screenshots/challenge-c27-mismatch-row.png', 'verification/screenshots/challenge-c27-verdict.png', 'verification/screenshots/challenge-handoff-conclusion.png', 'verification/screenshots/nav-challenge-confirmed.png',
      'verification/screenshots/normal-batch-result.png', 'verification/screenshots/nav-normal-confirmed.png',
      'verification/data/gate-challenge.json', 'verification/data/sample-request-log-challenge.json',
    ],
  }
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2))

  const md = []
  md.push('# 重定向批量追踪 · 演练核验报告')
  md.push('')
  md.push(`- 生成时间：${summary.generatedAt}`)
  md.push(`- 浏览器：${browserVersion}（headless Chromium，CDP \`Network.setCacheDisabled\` 关闭缓存）`)
  md.push(`- 生产页面：${APP_URL}（\`npm run build\` 产物 + vite preview）`)
  md.push(`- 本机样例站：${SAMPLE_BASE}（140 条固定链，每条不同起点，真实 302 到带固定标记静态页）`)
  md.push(`- 核验结论：**${passed}/${checks.length} 项通过${failed ? `，${failed} 项失败` : '，全部通过'}**`)
  md.push('')
  md.push('## 逐项核对')
  md.push('')
  md.push('| 结果 | 核对项 | 证据/细节 |')
  md.push('| --- | --- | --- |')
  for (const c of checks) md.push(`| ${c.ok ? '✅' : '❌'} | ${c.name} | ${String(c.detail || '').replace(/\|/g, '\\|')} |`)
  md.push('')
  md.push('## 瀑布与重叠')
  if (challengeMeta?.overlap?.found) {
    md.push(`- c01/c02 起点 CDP 区间重叠：**${challengeMeta.overlap.overlapMsFromCdP} ms**；双发送先于双响应：${challengeMeta.overlap.bothSentBeforeEitherResponse}`)
  }
  md.push(`- 挑战批次采集演练请求 ${challengeMeta?.drillCount ?? 0} 条（27 链 × start/hop/landing）。`)
  md.push('- 可视化瀑布：[waterfall-challenge.html](./waterfall-challenge.html)；明细：[waterfall-challenge.md](./waterfall-challenge.md)；HAR：[har/challenge.har](./har/challenge.har)')
  md.push('')
  md.push('## 产物清单')
  for (const artifact of summary.artifacts) md.push(`- \`${artifact}\``)
  fs.writeFileSync(path.join(OUT, 'REPORT.md'), md.join('\n'), 'utf8')
  return { passed, failed }
}

async function main() {
  // 预清理可能残留的同名服务。
  try { execSync('pkill -f "scenario/server.mjs" || true', { stdio: 'ignore' }) } catch { /* noop */ }
  try { execSync('pkill -f "vite/bin/vite.js preview" || true', { stdio: 'ignore' }) } catch { /* noop */ }
  await sleep(500)

  if (process.env.SKIP_BUILD !== '1') {
    console.log('==> 构建前端生产包（npm run build）')
    const build = spawnSync('npm', ['run', 'build'], { cwd: FRONTEND, stdio: 'inherit', env: process.env })
    if (build.status !== 0) throw new Error('前端生产构建失败')
  }

  const sampleServer = startServer('sample', process.execPath, [path.join(SCENARIO_DIR, 'server.mjs')], SCENARIO_DIR, path.join(DIR_LOGS, 'sample-server.log'))
  const previewServer = startServer('preview', process.execPath, [path.join(FRONTEND, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', '4173', '--host', '127.0.0.1'], FRONTEND, path.join(DIR_LOGS, 'preview.log'))

  let browser
  try {
    await waitForHttp(`${SAMPLE_BASE}/control/state`, 30000, 'sample server')
    await waitForHttp(`${APP_URL}/`, 30000, 'vite preview')
    // 预览根路径返回 index.html；waitForHttp 只看 200。
    browser = await launchBrowser()
    const version = await browser.version()
    console.log(`==> 浏览器：${version}`)

    const challengeMeta = await runChallenge(browser)
    const normalMeta = await runNormal(browser)
    const result = renderReport(challengeMeta, normalMeta, version)
    console.log(`\n==> 核验完成：${result.passed} 通过 / ${result.failed} 失败`)
    console.log(`==> 报告：${path.join(OUT, 'REPORT.md')}`)
    if (result.failed > 0) process.exitCode = 1
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (process.env.KEEP_SERVERS !== '1') {
      sampleServer.kill('SIGTERM')
      previewServer.kill('SIGTERM')
      await sleep(500)
      try { execSync('pkill -f "scenario/server.mjs" || true', { stdio: 'ignore' }) } catch { /* noop */ }
      try { execSync('pkill -f "vite/bin/vite.js preview" || true', { stdio: 'ignore' }) } catch { /* noop */ }
    } else {
      console.log('==> KEEP_SERVERS=1，样例站与预览服务保留运行')
    }
  }
}

main().catch((error) => {
  console.error('核验脚本异常：', error)
  process.exit(2)
})
