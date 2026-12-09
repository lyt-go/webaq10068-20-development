import type { EntryRow } from './types'

// 批量追踪 -> 交班清单 -> 导航策略确认 之间的权威核对记录。
// 只有批次中「真实请求核对一致」的链，及其确切落点，才允许用于导航确认。

const RUNS_KEY = 'script-guard-desk:handoff-runs:v1'
const ACTIVE_KEY = 'script-guard-desk:handoff-active:v1'

export type TraceVerdict = 'match' | 'mismatch' | 'error'

export interface HandoffHop {
  url: string
  kind: 'start' | 'redirect' | 'landing'
  status: number
}

export interface HandoffItem {
  chainKey: string
  registryId: number
  batchKey: string
  runId: string
  docId: string
  articleTitle: string
  entryKind: string
  entryLabel: string
  startUrl: string
  expectedLanding: string
  marker: string
  exactLanding: string
  actualMarker: string
  verdict: TraceVerdict
  reason?: string
  hops: HandoffHop[]
  durationMs: number
  closed: boolean
}

export interface HandoffArticle {
  docId: string
  title: string
  totalEntries: number
  verifiedEntries: number
  pendingEntries: number
  complete: boolean
  verifiedLabels: string[]
  pendingLabels: string[]
}

export interface HandoffRun {
  runId: string
  batchKey: 'challenge' | 'normal'
  batchName: string
  createdAt: string
  items: HandoffItem[]
  articles: HandoffArticle[]
}

export interface GuardDecision {
  ok: boolean
  message?: string
  item?: HandoffItem
}

function readRuns(): HandoffRun[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  try {
    const raw = window.localStorage.getItem(RUNS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as HandoffRun[]) : []
  } catch {
    return []
  }
}

export function loadHandoffRuns(): HandoffRun[] {
  return readRuns()
}

export function saveHandoffRun(run: HandoffRun): HandoffRun[] {
  const runs = readRuns()
  const index = runs.findIndex((item) => item.runId === run.runId)
  if (index >= 0) runs[index] = run
  else runs.push(run)
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(RUNS_KEY, JSON.stringify(runs))
    window.localStorage.setItem(ACTIVE_KEY, run.runId)
  }
  return runs
}

export function getActiveHandoffRun(): HandoffRun | null {
  const runs = readRuns()
  if (!runs.length) return null
  if (typeof window !== 'undefined' && window.localStorage) {
    const activeId = window.localStorage.getItem(ACTIVE_KEY)
    const active = runs.find((run) => run.runId === activeId)
    if (active) return active
  }
  return runs[runs.length - 1]
}

export function buildArticleCompleteness(items: HandoffItem[]): HandoffArticle[] {
  const byDoc = new Map<string, HandoffItem[]>()
  for (const item of items) {
    const list = byDoc.get(item.docId) ?? []
    list.push(item)
    byDoc.set(item.docId, list)
  }
  return [...byDoc.entries()].map(([docId, list]) => {
    const verified = list.filter((item) => item.verdict === 'match')
    const pending = list.filter((item) => item.verdict !== 'match')
    // 同一稿件的桌面/移动入口在链标题里带「（桌面版）/（移动版）」后缀，
    // 稿件级齐套清单统一还原为稿件名（去掉入口版次后缀）。
    const rawTitle = list[0]?.articleTitle ?? docId
    const title = rawTitle.replace(/（(?:桌面版|移动版)）》$/, '》')
    return {
      docId,
      title,
      totalEntries: list.length,
      verifiedEntries: verified.length,
      pendingEntries: pending.length,
      complete: pending.length === 0,
      verifiedLabels: verified.map((item) => `${item.entryLabel}（${item.chainKey}）`),
      pendingLabels: pending.map((item) => `${item.entryLabel}（${item.chainKey}）`),
    }
  })
}

/**
 * 导航策略「确认导航」的交班守卫：
 * 1. 目标URL必须与某条已核对一致链的「确切实际落点」逐字相同；
 * 2. 导航行若绑定了 handoffChainKey，必须与落点所属链一致；
 * 3. 导航行的稿件标识必须与落点所属稿件一致，防止借用另一条链的结果。
 */
export function evaluateNavConfirmation(row: EntryRow): GuardDecision {
  const targetUrl = String(row['目标URL'] ?? '').trim()
  if (!targetUrl) {
    return { ok: false, message: '导航记录缺少目标URL，不能确认导航' }
  }

  const runs = readRuns()
  const allItems = runs.flatMap((run) => run.items)
  const allowed = allItems.filter((item) => item.verdict === 'match' && item.exactLanding)

  const exact = allowed.find((item) => item.exactLanding === targetUrl)
  if (!exact) {
    const wrongActual = allItems.find(
      (item) => item.verdict !== 'match' && item.exactLanding && item.exactLanding === targetUrl,
    )
    if (wrongActual) {
      return {
        ok: false,
        message: `目标URL是不符链 ${wrongActual.chainKey}（稿件 ${wrongActual.docId} 的${wrongActual.entryLabel}）实际去到的页面；该链落点与登记不符、保持待核，不能用于交班确认`,
      }
    }
    const registeredExpected = allItems.find(
      (item) => item.verdict !== 'match' && item.expectedLanding === targetUrl,
    )
    if (registeredExpected) {
      return {
        ok: false,
        message: `目标URL是不符链 ${registeredExpected.chainKey} 登记的预期落点，但该链真实跳转结果与登记不符、未通过核对，不能据此确认导航`,
      }
    }
    return {
      ok: false,
      message: '目标URL不属于任何本批已核对一致链的确切落点；填入错误链实际页面或借用其他链结果都不能办结',
    }
  }

  const boundChainKey = String(row.handoffChainKey ?? '').trim()
  if (boundChainKey && boundChainKey !== exact.chainKey) {
    return {
      ok: false,
      message: `导航记录绑定链 ${boundChainKey}，但目标URL属于已核对链 ${exact.chainKey}（稿件 ${exact.docId}）；借用另一条链的结果不能办结`,
    }
  }

  const docId = String(row['稿件标识'] ?? '').trim()
  if (docId && docId !== exact.docId) {
    return {
      ok: false,
      message: `导航记录稿件标识为 ${docId}，而该确切落点属于稿件 ${exact.docId} 的链 ${exact.chainKey}；借用另一条链的结果不能办结`,
    }
  }

  return { ok: true, item: exact }
}
