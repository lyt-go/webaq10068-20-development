import type { EntryRow } from '@/data/types'
import { evaluateNavConfirmation } from '@/data/handoff-store'

export const MODULE = 'nav'
export const ENTITY = '导航策略'
export const NAME = '导航策略'
export const OPERATION_TERM = "确认导航"
export const FIELDS = ["目标URL", "打开方式", "来源验证", "稿件标识", "经手编辑", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["目标URL", "打开方式", "来源验证"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认导航": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

// 交班后的「确认导航」必须通过批量追踪核对：
// 只有本批允许交班的链及其确切落点（且稿件/链绑定一致）才能办结。
// 返回 null 表示放行；返回字符串为拒绝原因。
export function guardAction(action: string, row: EntryRow): string | null {
  if (action !== OPERATION_TERM) return null
  const decision = evaluateNavConfirmation(row)
  return decision.ok ? null : decision.message ?? '导航确认未通过交班核对'
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
