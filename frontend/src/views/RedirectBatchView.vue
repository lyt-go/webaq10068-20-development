<template>
  <section class="page batch-page" data-module="redirect-batch">
    <header class="page-head">
      <div>
        <h2>重定向链批量追踪 · 发布值班</h2>
        <p class="page-desc">
          对选定批次逐条发起<strong>真实浏览器请求</strong>，实际经过本机固定样例站跳转，逐条核对登记预期落点与实际落点及固定标记。
          演练请求仅限 {{ siteBase }} 这一组固定样例，页面不使用模拟时间线。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" data-testid="back-to-redirect" to="/redirect">返回重定向链登记（140 条）</RouterLink>
      </div>
    </header>

    <div class="batch-toolbar card">
      <label class="batch-select-field">
        <span>追踪批次</span>
        <select v-model="batchKey" data-testid="batch-select" :disabled="running">
          <option v-for="batch in batches" :key="batch.key" :value="batch.key">{{ batch.name }}</option>
        </select>
      </label>
      <button class="btn primary" data-testid="batch-start" type="button" :disabled="running" @click="startBatch">
        {{ running ? '正在发起真实追踪…' : '开始批量追踪' }}
      </button>
      <button
        class="btn"
        data-testid="batch-close-matched"
        type="button"
        :disabled="!lastRun || closedCount >= allowedItems.length || closing"
        @click="closeAllMatched"
      >
        办结全部匹配项（{{ closedCount }}/{{ allowedItems.length }}）
      </button>
      <button class="btn" data-testid="sync-nav-handoff" type="button" :disabled="!lastRun" @click="syncNavToStrategy()">
        生成交班清单并同步导航策略（{{ allowedItems.length }} 条）
      </button>
      <button class="btn ghost" data-testid="export-handoff" type="button" :disabled="!lastRun" @click="exportHandoffCsv">
        导出交班清单 CSV
      </button>
      <span v-if="errorMessage" class="error-text batch-error" data-testid="batch-error">{{ errorMessage }}</span>
    </div>

    <div class="gate-panel card" data-testid="gate-panel">
      <div class="gate-head">
        <strong>演练闸门 · 前两条独立链起点（c01 / c02）</strong>
        <span class="gate-state" data-testid="gate-state" :data-mode="gateState.mode" :data-held="gateState.heldKeys.join(',')">
          闸门模式：{{ gateModeText }}；挂起中：{{ gateState.heldKeys.join('、') || '无' }}；到达计数：{{ gateArrivalText }}
        </span>
      </div>
      <div class="gate-actions">
        <button class="btn" data-testid="gate-hold" type="button" @click="gateHold">挂起前两条起点</button>
        <button class="btn primary" data-testid="gate-release" type="button" @click="gateRelease">放行挂起请求</button>
        <button class="btn ghost" data-testid="gate-off" type="button" @click="gateOff">解除闸门</button>
        <span class="gate-hint">核验流程：先挂起 c01、c02 的起点响应 → 点击开始 → 等浏览器把两条起点请求都发出 → 再放行，从而在请求瀑布中形成真实重叠。</span>
      </div>
    </div>

    <div class="stat-row batch-stats" data-testid="batch-summary" :data-total="items.length" :data-matched="matchedCount" :data-mismatch="mismatchCount" :data-allowed="allowedItems.length" :data-closed="closedCount">
      <article class="stat-card"><span class="stat-label">本批链数</span><strong class="stat-value">{{ items.length }}</strong></article>
      <article class="stat-card"><span class="stat-label">核对匹配</span><strong class="stat-value ok">{{ matchedCount }}</strong></article>
      <article class="stat-card"><span class="stat-label">落点不符·待核</span><strong class="stat-value bad">{{ mismatchCount }}</strong></article>
      <article class="stat-card"><span class="stat-label">可交班链</span><strong class="stat-value">{{ allowedItems.length }}</strong></article>
      <article class="stat-card"><span class="stat-label">已办结</span><strong class="stat-value">{{ closedCount }}</strong></article>
    </div>

    <p class="run-state" data-testid="batch-run-state" :data-state="runState">
      <span data-testid="batch-progress-text">{{ runStateText }}</span>
    </p>

    <div class="table-scroll">
      <table class="data-table batch-table">
        <thead>
          <tr>
            <th>登记序号</th>
            <th>链编号</th>
            <th>稿件标识 / 标题</th>
            <th>入口</th>
            <th>起始URL（每条不同起点）</th>
            <th>登记预期落点</th>
            <th>实际落点（浏览器最终 URL）</th>
            <th>固定标记 预期 → 实际</th>
            <th>逐条核对结果</th>
            <th>状态 / 办结</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in items"
            :key="item.key"
            :data-testid="`batch-row-${item.registryId}`"
            :data-chain-key="item.key"
            :data-verdict="rowVerdict(item.key)"
            :data-closed="isClosed(item)"
            :class="rowClass(item.key)"
          >
            <td>{{ item.registryId }}</td>
            <td><code>{{ item.key }}</code></td>
            <td>
              <strong>{{ item.docId }}</strong>
              <div class="cell-sub">{{ item.articleTitle }}</div>
            </td>
            <td>{{ item.entryLabel }}</td>
            <td class="url-cell">{{ item.startUrl }}</td>
            <td class="url-cell expected-cell" data-testid="cell-expected">{{ item.registeredLandingUrl }}</td>
            <td class="url-cell actual-cell" data-testid="cell-actual">{{ resultOf(item.key)?.actualLanding ?? '—' }}</td>
            <td class="marker-cell" data-testid="cell-marker">
              <code>{{ item.marker }}</code>
              <span class="marker-arrow">→</span>
              <code :class="markerClass(item.key)">{{ resultOf(item.key)?.actualMarker ?? '—' }}</code>
            </td>
            <td data-testid="cell-verdict">
              <span class="badge" :class="badgeClass(item.key)">{{ verdictText(item.key) }}</span>
              <div v-if="resultOf(item.key)?.reason" class="reason-text">{{ resultOf(item.key)?.reason }}</div>
              <details v-if="resultOf(item.key)?.hops?.length" class="hops-detail">
                <summary>真实请求路径（{{ resultOf(item.key)?.hops.length }} 段）</summary>
                <ol>
                  <li v-for="(hop, index) in resultOf(item.key)?.hops" :key="index">
                    <span class="hop-kind">{{ hop.kind }}</span> {{ hop.url }}
                  </li>
                </ol>
              </details>
            </td>
            <td data-testid="cell-state">
              <span class="state-pill" :class="stateClass(item.key)">{{ stateText(item.key) }}</span>
              <button
                v-if="canClose(item)"
                class="link close-one"
                :data-testid="`batch-close-${item.registryId}`"
                type="button"
                @click="closeOne(item)"
              >办结</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <section v-if="lastRun" class="card conclusion-card" data-testid="handoff-conclusion">
      <h3>交班结论（{{ lastRun.batchName }}）</h3>
      <ul class="conclusion-list">
        <li>
          本批共 <strong>{{ lastRun.items.length }}</strong> 条链：
          <strong class="ok-text">{{ matchedCount }}</strong> 条预期落点与实际落点（含固定标记）完全一致；
          <strong class="bad-text">{{ mismatchCount }}</strong> 条不一致，保持「待核」，不进入交班清单。
        </li>
        <li>
          允许随本次交班的链共 <strong>{{ allowedItems.length }}</strong> 条，交班清单以每条链的<strong>确切实际落点</strong>为准；
          接班人在「导航策略」中只能逐条确认这些链，系统会核对链绑定与稿件标识。
        </li>
        <li v-for="article in lastRun.articles" :key="article.docId" :class="article.complete ? 'article-ok' : 'article-bad'">
          <template v-if="article.complete">
            稿件 <strong>{{ article.docId }}</strong>《{{ article.title }}》：{{ article.totalEntries }} 个入口全部核对一致（{{ article.verifiedLabels.join('；') }}），可列为整稿交齐。
          </template>
          <template v-else>
            <strong>稿件 {{ article.docId }}《{{ article.title }}》仍缺一个有效入口，交班清单不得列作整稿交齐。</strong>
            该稿件两个入口中：{{ article.verifiedLabels.join('；') }} 已核对正确，<strong>该正确入口作为独立链可以随本次交班使用</strong>，其确切落点可用于对应那一笔导航确认；
            而 {{ article.pendingLabels.join('；') }} 的实际落点与登记不符，保持待核，不得交班，也不能用它实际去到的页面或借用其他链结果完成确认。
          </template>
        </li>
      </ul>
      <p class="final-statement" data-testid="handoff-final-statement">
        明确结论：同稿已核对正确的入口可随本次交班使用，但该稿件仍缺一个有效入口，<strong>不能按整稿交齐</strong>。
        导航确认只接受本批允许交班的 {{ allowedItems.length }} 条链及其确切落点；填入错误链实际页面、登记预期页面或借用另一条链的结果，都会被导航策略守卫拦截，不能办结。
      </p>
      <RouterLink class="btn primary" data-testid="go-nav-confirm" to="/nav">前往导航策略逐条点确认导航 →</RouterLink>
    </section>

    <section v-if="articleRows.length" class="card checklist-card" data-testid="article-checklist">
      <h3>交班清单 · 稿件入口齐套情况</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>稿件标识</th><th>标题</th><th>登记入口数</th><th>核对正确</th><th>待核</th><th>交班清单结论</th></tr></thead>
          <tbody>
            <tr v-for="article in articleRows" :key="article.docId" :data-testid="`article-row-${article.docId}`" :data-complete="String(article.complete)">
              <td><strong>{{ article.docId }}</strong></td>
              <td>{{ article.title }}</td>
              <td>{{ article.totalEntries }}</td>
              <td class="ok-text">{{ article.verifiedEntries }}</td>
              <td class="bad-text">{{ article.pendingEntries }}</td>
              <td>
                <span v-if="article.complete" class="badge match">整稿交齐</span>
                <span v-else class="badge mismatch">缺入口 · 不得整稿交齐</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="allowedItems.length" class="card handoff-list-card" data-testid="handoff-list">
      <h3>本批允许交班链与确切落点（{{ allowedItems.length }} 条，已同步/可同步至导航策略）</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>链编号</th><th>稿件标识</th><th>入口</th><th>确切落点（导航确认唯一依据）</th><th>固定标记</th><th>办结状态</th></tr></thead>
          <tbody>
            <tr v-for="item in allowedItems" :key="item.chainKey" :data-testid="`handoff-item-${item.chainKey}`">
              <td><code>{{ item.chainKey }}</code></td>
              <td>{{ item.docId }}</td>
              <td>{{ item.entryLabel }}</td>
              <td class="url-cell actual-cell" data-testid="handoff-exact-url">{{ item.exactLanding }}</td>
              <td><code>{{ item.actualMarker }}</code></td>
              <td>{{ item.closed ? '已办结' : '已核对·待交班办结' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <footer class="page-foot">
      <span>批量追踪记录与交班清单保存在本机浏览器 localStorage；样例站：{{ siteBase }}</span>
      <span>所有核对均来自浏览器真实请求与响应，而非页面模拟数据</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { listRows, saveRows } from '@/data/local-store'
import {
  SCENARIO_BATCHES,
  SCENARIO_CHAIN_DETAILS,
  SCENARIO_SITE_BASE,
  type ScenarioChainDetail,
} from '@/data/redirect-scenario.generated'
import { traceChain, type ChainTraceResult } from '@/domain/redirect-trace'
import {
  buildArticleCompleteness,
  getActiveHandoffRun,
  saveHandoffRun,
  type HandoffArticle,
  type HandoffItem,
  type HandoffRun,
} from '@/data/handoff-store'
import type { EntryRow } from '@/data/types'

const batches = SCENARIO_BATCHES
const siteBase = SCENARIO_SITE_BASE

type BatchKey = 'challenge' | 'normal'
const batchKey = ref<BatchKey>('challenge')
const running = ref(false)
const closing = ref(false)
const runState = ref<'idle' | 'running' | 'done'>('idle')
const results = ref<Record<string, ChainTraceResult>>({})
const lastRun = ref<HandoffRun | null>(null)
const errorMessage = ref('')
const registryRows = ref<EntryRow[]>([])

interface GateState {
  mode: 'off' | 'manual' | 'rendezvous'
  holdKeys: string[]
  heldKeys: string[]
  arrivalCounts: Record<string, number>
}
const gateState = ref<GateState>({ mode: 'off', holdKeys: [], heldKeys: [], arrivalCounts: {} })
let gateTimer: number | undefined

const batchDef = computed(() => batches.find((batch) => batch.key === batchKey.value) ?? batches[0])
const items = computed<ScenarioChainDetail[]>(() =>
  batchDef.value.chainKeys.map((key) => SCENARIO_CHAIN_DETAILS[key]).filter(Boolean),
)

const matchedResults = computed(() => items.value.map((item) => results.value[item.key]).filter((r): r is ChainTraceResult => Boolean(r) && r.verdict === 'match'))
const matchedCount = computed(() => matchedResults.value.length)
const mismatchCount = computed(
  () => items.value.filter((item) => {
    const verdict = results.value[item.key]?.verdict
    return verdict === 'mismatch' || verdict === 'error'
  }).length,
)
const allowedItems = computed<HandoffItem[]>(() => lastRun.value?.items.filter((item) => item.verdict === 'match') ?? [])
const closedCount = computed(() => allowedItems.value.filter((item) => item.closed).length)
const articleRows = computed<HandoffArticle[]>(() => lastRun.value?.articles ?? [])

const runStateText = computed(() => {
  if (runState.value === 'running') return `追踪进行中：已返回 ${Object.keys(results.value).length} / ${items.value.length}`
  if (runState.value === 'done') return `追踪完成：${items.value.length} 条全部返回，匹配 ${matchedCount.value} 条，不符/失败 ${mismatchCount.value} 条`
  return '尚未开始：点击「开始批量追踪」后，页面会对本批全部链并发发起真实请求'
})
const gateModeText = computed(() => ({ off: '关闭', manual: '手动挂起', rendezvous: '齐达自动放行' })[gateState.value.mode])
const gateArrivalText = computed(() =>
  (gateState.value.holdKeys.length ? gateState.value.holdKeys : ['c01', 'c02'])
    .map((key) => `${key}=${gateState.value.arrivalCounts[key] ?? 0}`)
    .join('，'),
)

function resultOf(key: string): ChainTraceResult | undefined {
  return results.value[key]
}

function rowVerdict(key: string): 'pending' | 'match' | 'mismatch' | 'error' {
  const verdict = results.value[key]?.verdict
  if (verdict === 'match') return 'match'
  if (verdict === 'mismatch') return 'mismatch'
  if (verdict === 'error') return 'error'
  return 'pending'
}

function verdictText(key: string): string {
  const verdict = rowVerdict(key)
  if (verdict === 'match') return '预期=实际 · 匹配'
  if (verdict === 'mismatch') return '落点不符 · 保持待核'
  if (verdict === 'error') return '请求失败 · 待核'
  return '待追踪'
}

function badgeClass(key: string): string {
  return `badge-${rowVerdict(key)}`
}

function markerClass(key: string): string {
  const verdict = rowVerdict(key)
  if (verdict === 'match') return 'marker-ok'
  if (verdict === 'mismatch' || verdict === 'error') return 'marker-bad'
  return ''
}

function stateText(key: string): string {
  const row = registryRows.value.find((entry) => String(entry.chainKey ?? '') === key)
  if (row?.status === '已确认') return '已办结'
  const verdict = rowVerdict(key)
  if (verdict === 'match') return '已核对·可办结'
  if (verdict === 'mismatch' || verdict === 'error') return '待核'
  if (runState.value === 'running') return '追踪中'
  return '未追踪'
}

function stateClass(key: string): string {
  const row = registryRows.value.find((entry) => String(entry.chainKey ?? '') === key)
  if (row?.status === '已确认') return 'state-closed'
  return `state-${rowVerdict(key)}`
}

function isClosed(item: ScenarioChainDetail): boolean {
  return registryRows.value.some((row) => String(row.chainKey ?? '') === item.key && row.status === '已确认')
}

function canClose(item: ScenarioChainDetail): boolean {
  return rowVerdict(item.key) === 'match' && !isClosed(item)
}

function rowClass(key: string): string {
  const verdict = rowVerdict(key)
  if (verdict === 'match') return 'row-match'
  if (verdict === 'mismatch' || verdict === 'error') return 'row-mismatch'
  return ''
}

function hydrateFromRun(run: HandoffRun | null) {
  if (!run) return
  lastRun.value = run
  const hydrated: Record<string, ChainTraceResult> = {}
  for (const item of run.items) {
    hydrated[item.chainKey] = {
      chainKey: item.chainKey,
      registryId: item.registryId,
      batchKey: item.batchKey,
      docId: item.docId,
      articleTitle: item.articleTitle,
      entryKind: item.entryKind,
      entryLabel: item.entryLabel,
      startUrl: item.startUrl,
      expectedLanding: item.expectedLanding,
      expectedMarker: item.marker,
      actualLanding: item.exactLanding || null,
      actualMarker: item.actualMarker || null,
      markerFound: Boolean(item.actualMarker),
      hops: item.hops ?? [],
      verdict: item.verdict === 'match' ? 'match' : item.verdict === 'error' ? 'error' : 'mismatch',
      reason: item.reason,
      startedAt: 0,
      durationMs: item.durationMs,
      httpStatus: 200,
    }
  }
  results.value = hydrated
  runState.value = 'done'
}

async function startBatch() {
  errorMessage.value = ''
  running.value = true
  runState.value = 'running'
  results.value = {}
  lastRun.value = null
  try {
    const details = items.value
    // 关键：先同步发起本批全部 fetch（每个 traceChain 在第一个 await 前完成 fetch 调用），
    // 保证前两条独立链的起点请求在浏览器中并发发出，而不是逐条串行。
    const traced = await Promise.all(
      details.map(async (detail) => {
        const result = await traceChain(detail)
        results.value[detail.key] = result
        return result
      }),
    )

    const runId = `BATCH-${batchKey.value.toUpperCase()}-${Date.now().toString(36)}`
    const runItems: HandoffItem[] = traced.map((result) => ({
      chainKey: result.chainKey,
      registryId: result.registryId,
      batchKey: batchKey.value,
      runId,
      docId: result.docId,
      articleTitle: result.articleTitle,
      entryKind: result.entryKind,
      entryLabel: result.entryLabel,
      startUrl: result.startUrl,
      expectedLanding: result.expectedLanding,
      marker: result.expectedMarker,
      exactLanding: result.actualLanding ?? '',
      actualMarker: result.actualMarker ?? '',
      verdict: result.verdict,
      reason: result.reason,
      hops: result.hops,
      durationMs: result.durationMs,
      closed: false,
    }))
    const run: HandoffRun = {
      runId,
      batchKey: batchKey.value,
      batchName: batchDef.value.name,
      createdAt: new Date().toISOString(),
      items: runItems,
      articles: buildArticleCompleteness(runItems),
    }
    saveHandoffRun(run)
    lastRun.value = run
    // 批次完成即把允许交班链写入导航策略（接班人随后可直接在 /nav 逐条确认）；
    // 工具栏按钮仍可在办结后重新同步。
    syncNavToStrategy(run)
    await reloadRegistry()
    runState.value = 'done'
    void pollGate()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '批量追踪失败'
    runState.value = 'idle'
  } finally {
    running.value = false
  }
}

async function reloadRegistry() {
  registryRows.value = listRows('redirect')
}

function closeChainKeys(keys: string[]) {
  const run = lastRun.value
  if (!run) return
  const rows = listRows('redirect')
  for (const key of keys) {
    const item = run.items.find((candidate) => candidate.chainKey === key)
    if (!item || item.verdict !== 'match') continue
    const index = rows.findIndex((row) => String(row.chainKey ?? '') === key)
    if (index >= 0) {
      rows[index] = { ...rows[index], status: '已确认', pending: false }
    }
    item.closed = true
  }
  saveRows('redirect', rows)
  saveHandoffRun(run)
  void reloadRegistry()
}

async function closeAllMatched() {
  closing.value = true
  try {
    closeChainKeys(allowedItems.value.map((item) => item.chainKey))
  } finally {
    closing.value = false
  }
}

function closeOne(item: ScenarioChainDetail) {
  closeChainKeys([item.key])
}

function syncNavToStrategy(run: HandoffRun | null = lastRun.value) {
  if (!run) return
  const navRows = listRows('nav')
  const next = [...navRows]
  const today = new Date().toISOString().slice(0, 10)
  for (const item of run.items.filter((candidate) => candidate.verdict === 'match')) {
    const values: Record<string, string> = {
      目标URL: item.exactLanding,
      打开方式: '当前标签页跟随真实跳转',
      来源验证: `批量追踪真实请求核对一致（${run.runId}）`,
      稿件标识: item.docId,
      经手编辑: '发布值班员',
      登记日期: today,
      备注: `${item.entryLabel}｜链${item.chainKey}｜固定标记${item.actualMarker}｜${run.batchKey}批交班`,
    }
    const index = next.findIndex((row) => String(row.handoffChainKey ?? '') === item.chainKey)
    if (index >= 0) {
      next[index] = { ...next[index], ...values, status: '待确认', pending: true, handoffRunId: run.runId }
    } else {
      const id = Math.max(0, ...next.map((row) => Number(row.id) || 0)) + 1
      next.push({
        id,
        status: '待确认',
        pending: true,
        abnormal: false,
        ...values,
        handoffChainKey: item.chainKey,
        handoffRunId: run.runId,
        handoffBatch: run.batchKey,
      })
    }
  }
  saveRows('nav', next)
  errorMessage.value = ''
}

function exportHandoffCsv() {
  const run = lastRun.value
  if (!run) return
  const header = ['链编号', '批次', '稿件标识', '稿件标题', '入口', '起始URL', '登记预期落点', '确切实际落点', '预期标记', '实际标记', '核对结论', '是否办结']
  const lines = [header.join(',')]
  for (const item of run.items) {
    const cells = [
      item.chainKey, run.batchKey, item.docId, item.articleTitle, item.entryLabel,
      item.startUrl, item.expectedLanding, item.exactLanding, item.marker, item.actualMarker,
      item.verdict === 'match' ? '匹配' : '不符待核', item.closed ? '已办结' : '未办结',
    ].map((value) => {
      const text = String(value ?? '')
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    })
    lines.push(cells.join(','))
  }
  const blob = new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `重定向批量交班清单-${run.batchKey}-${run.runId}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

async function fetchGate(path: string, options?: RequestInit) {
  const response = await fetch(`${siteBase}/control${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
  })
  if (!response.ok) throw new Error(`闸门控制失败：HTTP ${response.status}`)
  return (await response.json()) as GateState
}

async function pollGate() {
  try {
    gateState.value = await fetchGate('/state')
  } catch {
    // 样例站未启动时静默，面板保留最后状态。
  }
}

async function gateHold() {
  try {
    gateState.value = await fetchGate('/gate', {
      method: 'POST',
      body: JSON.stringify({ mode: 'manual', holdKeys: ['c01', 'c02'] }),
    })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '闸门操作失败'
  }
}

async function gateRelease() {
  try {
    gateState.value = await fetchGate('/release', { method: 'POST' })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '闸门放行失败'
  }
}

async function gateOff() {
  try {
    gateState.value = await fetchGate('/gate', { method: 'POST', body: JSON.stringify({ mode: 'off' }) })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '闸门解除失败'
  }
}

onMounted(async () => {
  await reloadRegistry()
  const active = getActiveHandoffRun()
  if (active && active.batchKey === batchKey.value) hydrateFromRun(active)
  await pollGate()
  gateTimer = window.setInterval(() => void pollGate(), 800)
})

onUnmounted(() => {
  if (gateTimer !== undefined) window.clearInterval(gateTimer)
})
</script>
