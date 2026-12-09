// 演练场景单一事实源生成器（零依赖，Node 直接运行）。
//
// 产出：
//   1. scenario/chains.json                         样例站服务器读取的链清单
//   2. scenario/site/land/*.html                     带固定标记的静态落点页
//   3. scenario/site/index.html                      样例站首页（不参与追踪）
//   4. frontend/src/data/redirect-scenario.generated.ts  工作台 140 条登记 + 批次元数据
//
// 运行：node tools/build-scenario.mjs
// 演练请求严格限定在本文件定义的本机固定样例（127.0.0.1:8123）。

import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCENARIO_DIR = join(ROOT, 'scenario')
const SITE_DIR = join(SCENARIO_DIR, 'site')
const LAND_DIR = join(SITE_DIR, 'land')
const GENERATED_TS = join(ROOT, 'frontend', 'src', 'data', 'redirect-scenario.generated.ts')

const HOST = '127.0.0.1'
const PORT = Number(process.env.SAMPLE_PORT || 8123)
const BASE = `http://${HOST}:${PORT}`
const SCENARIO_ID = 'drill-redirect-20261209'
const DRILL_DATE = '2026-12-09'
const OPERATOR = '发布值班员'

const chains = []

function addChain(c) {
  chains.push({
    batch: 'registry',
    entryKind: 'standard',
    entryLabel: '固定样例入口',
    mismatch: false,
    gate: false,
    ...c,
  })
}

// ---- 挑战批次：27 条 = 25 条其他稿件（全部匹配）+ 同一稿件 ART-2026-026 的两个入口 ----
const articleTitles = [
  '北岭步道秋季巡检通讯', '河谷观景台开放公告', '松涛林道养护报告', '湖滨栈道修缮纪实',
  '山脊缆车试运行通知', '银杏大道最佳观赏期', '溪谷木桥通行提示', '云雾营地预约指南',
  '古道碑刻保护进展', '湿地观鸟季节报', '竹海环线导览更新', '石桥村接驳时刻表',
  '山顶气象站数据月报', '花海节交通管制公告', '温泉步道安全检查', '溶洞景区限流说明',
  '红叶专线班次调整', '湖畔日出观测指南', '森林消防演练通告', '步道标识更换记录',
  '茶山步道采茶季提示', '峡谷漂流开漂公告', '古城墙灯光秀安排', '驿站服务时间更新',
  '生态步道志愿者招募',
]

for (let i = 1; i <= 25; i += 1) {
  const nn = String(i).padStart(2, '0')
  const key = `c${nn}`
  const id = i
  const docId = `ART-2026-${String(i).padStart(3, '0')}`
  addChain({
    key,
    registryId: id,
    batch: 'challenge',
    docId,
    articleTitle: `《${articleTitles[i - 1]}》`,
    entryKind: 'standard',
    entryLabel: '读者入口',
    startPath: `/go/${key}/start`,
    hopPath: `/go/${key}/hop`,
    registeredLandingPath: `/land/${key}.html`,
    marker: `MARK-${key.toUpperCase()}-OK${nn}`,
    actualLandingPath: `/land/${key}.html`,
    actualMarker: `MARK-${key.toUpperCase()}-OK${nn}`,
    gate: i <= 2, // 前两条独立链的起点受演练闸门控制
  })
}

// 同一稿件 ART-2026-026：桌面入口（核对正确，可随班交接）
addChain({
  key: 'c26',
  registryId: 26,
  batch: 'challenge',
  docId: 'ART-2026-026',
  articleTitle: '《北岭步道秋季开放指南（桌面版）》',
  entryKind: 'desktop',
  entryLabel: '桌面读者入口',
  startPath: '/go/art26-desktop/start',
  hopPath: '/go/art26-desktop/hop',
  registeredLandingPath: '/land/art26-desktop.html',
  marker: 'MARK-ART26-DESKTOP-7Q',
  actualLandingPath: '/land/art26-desktop.html',
  actualMarker: 'MARK-ART26-DESKTOP-7Q',
  mismatch: false,
})

// 同一稿件 ART-2026-026：移动入口（实际落到旧版移动页，与登记不符 → 待核）
addChain({
  key: 'c27',
  registryId: 27,
  batch: 'challenge',
  docId: 'ART-2026-026',
  articleTitle: '《北岭步道秋季开放指南（移动版）》',
  entryKind: 'mobile',
  entryLabel: '移动读者入口',
  startPath: '/go/art26-mobile/start',
  hopPath: '/go/art26-mobile/hop',
  registeredLandingPath: '/land/art26-mobile.html',
  marker: 'MARK-ART26-MOBILE-9K',
  actualLandingPath: '/land/art26-mobile-wrong.html',
  actualMarker: 'MARK-ART26-MOBILE-WRONG-3X',
  mismatch: true,
  mismatchNote: '登记落点为新版移动页 art26-mobile.html；本机跳转实际到达已停用的旧版移动页 art26-mobile-wrong.html，固定标记不一致。',
})

// ---- 普通批次：3 条全部匹配的链，用于追踪 → 导航确认 全链路核对 ----
for (let i = 1; i <= 3; i += 1) {
  const nn = String(i).padStart(2, '0')
  const key = `n${nn}`
  const id = 100 + i
  addChain({
    key,
    registryId: id,
    batch: 'normal',
    docId: `ART-2026-${100 + i}`,
    articleTitle: `《普通批次核对样例 ${nn}》`,
    entryKind: 'standard',
    entryLabel: '普通核对入口',
    startPath: `/go/${key}/start`,
    hopPath: `/go/${key}/hop`,
    registeredLandingPath: `/land/${key}.html`,
    marker: `MARK-${key.toUpperCase()}-OK${nn}`,
    actualLandingPath: `/land/${key}.html`,
    actualMarker: `MARK-${key.toUpperCase()}-OK${nn}`,
  })
}

// ---- 其余登记：补足生产浏览器中的 140 条登记（均为本机固定样例链）----
const fillerIds = []
for (let id = 28; id <= 100; id += 1) fillerIds.push(id)
for (let id = 104; id <= 140; id += 1) fillerIds.push(id)
for (const id of fillerIds) {
  const key = `f${id}`
  addChain({
    key,
    registryId: id,
    batch: 'registry',
    docId: `ART-2026-R${id}`,
    articleTitle: `《在册登记样例稿件 ${id}》`,
    entryKind: 'standard',
    entryLabel: `在册入口 ${id}`,
    startPath: `/go/${key}/start`,
    hopPath: `/go/${key}/hop`,
    registeredLandingPath: `/land/${key}.html`,
    marker: `MARK-${key.toUpperCase()}-OK`,
    actualLandingPath: `/land/${key}.html`,
    actualMarker: `MARK-${key.toUpperCase()}-OK`,
  })
}

chains.sort((a, b) => a.registryId - b.registryId)

const challengeKeys = chains.filter((c) => c.batch === 'challenge').map((c) => c.key)
const normalKeys = chains.filter((c) => c.batch === 'normal').map((c) => c.key)
if (challengeKeys.length !== 27) throw new Error(`挑战批次应为 27 条，实际 ${challengeKeys.length}`)
if (normalKeys.length !== 3) throw new Error(`普通批次应为 3 条，实际 ${normalKeys.length}`)
if (chains.length !== 140) throw new Error(`登记总数应为 140，实际 ${chains.length}`)

const manifest = {
  scenarioId: SCENARIO_ID,
  drillDate: DRILL_DATE,
  operator: OPERATOR,
  site: { host: HOST, port: PORT, baseUrl: BASE },
  gate: { holdKeys: ['c01', 'c02'], description: '前两条独立挑战链的起点响应闸门' },
  batches: [
    { key: 'challenge', name: '挑战批次（27 条）', chainKeys: challengeKeys },
    { key: 'normal', name: '普通批次（3 条）', chainKeys: normalKeys },
  ],
  chains,
}

// ---- 写 chains.json ----
mkdirSync(SCENARIO_DIR, { recursive: true })
writeFileSync(join(SCENARIO_DIR, 'chains.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

// ---- 写静态标记页（每个链的实际落点 + 登记落点都落盘为真实静态页）----
rmSync(LAND_DIR, { recursive: true, force: true })
mkdirSync(LAND_DIR, { recursive: true })

const writtenPages = new Set()
function writeMarkerPage(chain, pagePath, marker, { wrong = false, registered = false } = {}) {
  const file = join(SITE_DIR, pagePath.replace(/^\//, ''))
  if (writtenPages.has(pagePath)) return
  writtenPages.add(pagePath)
  const note = wrong
    ? '本页是该移动入口实际跳转到达的旧版页面，与登记落点不符；固定标记为错误链实际标记。'
    : registered && chain.mismatch
      ? '本页是 c27 移动入口登记的预期落点（新版移动页），但演练中该链实际并未到达本页。'
      : '本页是重定向链到达的带固定标记静态页。'
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${chain.articleTitle} · 固定标记页</title>
  <style>
    body { font-family: "PingFang SC", "Microsoft YaHei", sans-serif; background: #f6f8fb; color: #1f2937; margin: 0; padding: 40px; }
    .marker-card { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #d8dee6; border-radius: 12px; padding: 28px 32px; }
    .marker-line { font-size: 18px; }
    code#fixed-marker { font-size: 20px; font-weight: 700; color: #175849; background: #e6ede7; padding: 4px 10px; border-radius: 6px; }
    .meta { color: #64748b; font-size: 13px; line-height: 1.9; }
    .note { margin-top: 18px; padding: 12px 14px; border-radius: 8px; background: ${wrong ? '#fef3f2' : '#f0f7f4'}; border: 1px solid ${wrong ? '#fecdca' : '#cfdbd5'}; font-size: 13px; }
    .bad-tag { display: inline-block; background: #b42318; color: #fff; border-radius: 999px; padding: 2px 12px; font-size: 12px; margin-left: 8px; }
  </style>
</head>
<body>
  <main class="marker-card" data-page="${pagePath}">
    <h1>${chain.articleTitle}${wrong ? '<span class="bad-tag">实际落点·与登记不符</span>' : ''}</h1>
    <p class="marker-line">固定标记：<code id="fixed-marker" data-marker="${marker}">${marker}</code></p>
    <p class="meta">
      链编号：${chain.key}（登记序号 ${chain.registryId}）<br />
      稿件标识：${chain.docId}<br />
      入口类型：${chain.entryLabel}<br />
      页面路径：${pagePath}
    </p>
    <p class="note">${note}</p>
  </main>
</body>
</html>
`
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html, 'utf8')
}

for (const chain of chains) {
  writeMarkerPage(chain, chain.actualLandingPath, chain.actualMarker, { wrong: chain.mismatch })
  if (chain.registeredLandingPath !== chain.actualLandingPath) {
    writeMarkerPage(chain, chain.registeredLandingPath, chain.marker, { registered: true })
  }
}

writeFileSync(
  join(SITE_DIR, 'index.html'),
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><title>本机重定向演练样例站</title></head>
<body style="font-family:sans-serif;padding:40px">
<h1>本机重定向演练样例站</h1>
<p>本站点由 <code>tools/build-scenario.mjs</code> 生成，只承载发布值班批量追踪的固定演练样例。</p>
<p>链清单见 <code>scenario/chains.json</code>；控制接口见 <code>/control/state</code>。</p>
</body></html>
`,
  'utf8',
)

// ---- 写前端生成数据 ----
const tsRows = chains.map((c) => ({
  id: c.registryId,
  status: '待确认',
  pending: true,
  abnormal: false,
  '起始URL': `${BASE}${c.startPath}`,
  '跳转次数': '2',
  '最终目标': `${BASE}${c.registeredLandingPath}`,
  '稿件标识': c.docId,
  '经手编辑': OPERATOR,
  '登记日期': DRILL_DATE,
  '备注': `${c.entryLabel}｜固定演练样例｜批次${c.batch}`,
  scenarioId: SCENARIO_ID,
  chainKey: c.key,
  batch: c.batch,
  entryKind: c.entryKind,
}))

const details = {}
for (const c of chains) {
  details[c.key] = {
    key: c.key,
    registryId: c.registryId,
    batch: c.batch,
    docId: c.docId,
    articleTitle: c.articleTitle,
    entryKind: c.entryKind,
    entryLabel: c.entryLabel,
    startUrl: `${BASE}${c.startPath}`,
    hopUrl: `${BASE}${c.hopPath}`,
    registeredLandingUrl: `${BASE}${c.registeredLandingPath}`,
    marker: c.marker,
    actualLandingUrl: `${BASE}${c.actualLandingPath}`,
    actualMarker: c.actualMarker,
    mismatch: c.mismatch,
    mismatchNote: c.mismatchNote ?? '',
    gate: c.gate,
  }
}

const ts = `// 本文件由 tools/build-scenario.mjs 自动生成，请勿手工修改。
// 场景：发布值班员重定向链批量追踪（140 条登记 / 挑战批次 27 条 / 普通批次 3 条）。
import type { EntryRow } from './types'

export const SCENARIO_ID = ${JSON.stringify(SCENARIO_ID)}
export const SCENARIO_SITE_BASE = ${JSON.stringify(BASE)}
export const SCENARIO_DRILL_DATE = ${JSON.stringify(DRILL_DATE)}
export const SCENARIO_OPERATOR = ${JSON.stringify(OPERATOR)}

export interface ScenarioChainDetail {
  key: string
  registryId: number
  batch: string
  docId: string
  articleTitle: string
  entryKind: string
  entryLabel: string
  startUrl: string
  hopUrl: string
  registeredLandingUrl: string
  marker: string
  actualLandingUrl: string
  actualMarker: string
  mismatch: boolean
  mismatchNote: string
  gate: boolean
}

export const SCENARIO_BATCHES: ReadonlyArray<{ key: 'challenge' | 'normal'; name: string; chainKeys: readonly string[] }> = ${JSON.stringify(
    manifest.batches.map((b) => ({ key: b.key, name: b.name, chainKeys: b.chainKeys })),
    null,
    2,
  )}

export const SCENARIO_CHAIN_DETAILS: Record<string, ScenarioChainDetail> = ${JSON.stringify(details, null, 2)}

// 写入工作台「重定向链」模块的 140 条登记（字段与 modules.ts 中 redirect.fields 对齐）。
export const SCENARIO_REDIRECT_ROWS: EntryRow[] = ${JSON.stringify(tsRows, null, 2)}
`

mkdirSync(dirname(GENERATED_TS), { recursive: true })
writeFileSync(GENERATED_TS, ts, 'utf8')

console.log(`[build-scenario] chains=${chains.length} challenge=${challengeKeys.length} normal=${normalKeys.length}`)
console.log(`[build-scenario] manifest -> ${join(SCENARIO_DIR, 'chains.json')}`)
console.log(`[build-scenario] pages   -> ${LAND_DIR} (${writtenPages.size} 个静态页)`)
console.log(`[build-scenario] ts      -> ${GENERATED_TS}`)
console.log(`[build-scenario] site    -> ${BASE}`)
