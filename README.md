# 脚本拦截看板

登记跨域脚本拦截规则，核对启用前后的请求过滤及安全风险处置。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/views/RedirectBatchView.vue  重定向链批量追踪（发布值班）
│   ├── src/domain/redirect-trace.ts     真实 fetch 重定向追踪引擎
│   ├── src/domain/nav.ts                导航确认交班守卫
│   ├── src/data/handoff-store.ts        批次交班记录与落点核对
│   ├── src/data/redirect-scenario.generated.ts  140 条演练登记（生成）
│   ├── src/api/local-service.ts         本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── scenario/                 本机自有站演练样例
│   ├── chains.json           140 链 / 27 挑战 / 3 普通的单一事实清单
│   ├── server.mjs            302 跳转 + c01/c02 重叠闸门 + /control 接口
│   └── site/land/*.html      带固定标记的静态落点页
├── tools/
│   ├── build-scenario.mjs    生成 chains.json、静态页与前端场景数据
│   ├── start-drill.sh        一键启动样例站 + 生产预览
│   └── verify/run-e2e.cjs    关闭缓存 Chromium 的端到端核验与瀑布取证
├── verification/             核验报告、HAR、瀑布、JSON 证据与截图（运行后生成）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 拦截规则 | `filtr` | 拦截规则 | 规则名称、匹配模式、生效范围 |
| 跨域白名单 | `domain` | 跨域白名单 | 域名、通配范围、协议限制 |
| 脚本标签 | `script` | 脚本标签 | 标签来源、脚本摘要、哈希校验 |
| CSP策略 | `csp` | CSP策略 | 策略名称、允许来源、报告端点 |
| 违规事件 | `violation` | 违规事件 | 受侵资源、违规类型、发生时刻 |
| 注入检测 | `inject` | 注入检测 | 检测规则、目标元素、检测时刻 |
| 沙箱隔离 | `sandbox` | 沙箱隔离 | 隔离标识、宿主页面、隔离等级 |
| 内嵌框架 | `iframe` | 内嵌框架 | 框架来源、权限声明、嵌套深度 |
| Cookie策略 | `cookie` | Cookie策略 | 站点范围、跨站行为、安全标记 |
| 重定向链 | `redirect` | 重定向链 | 起始URL、跳转次数、最终目标 |
| 表单提交 | `form` | 表单提交 | 表单编号、提交目标、字段加密 |
| 存储审计 | `storage` | 存储审计 | 存储类型、键名列表、数据体积 |
| Worker审查 | `worker` | Worker审查 | Worker脚本、消息端口、终止条件 |
| eval追踪 | `eval` | eval追踪 | 调用来源、参数预览、异常处理 |
| 导航策略 | `nav` | 导航策略 | 目标URL、打开方式、来源验证 |
| 协议检查 | `protoc` | 协议检查 | 请求URL、协议版本、证书链 |
| 资源哈希 | `hash` | 资源哈希 | 资源路径、算法名称、哈希数值 |
| 污点汇集 | `sink` | 污点汇集 | 汇点路径、来源分支、流经标记 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `script-guard-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 重定向链批量追踪（发布值班交接演练）

「重定向链」模块保留逐条「追踪跳转」的登记动作（只流转状态、不发请求的旧行为）；
在此之外新增了**给发布值班员使用的批量追踪入口**：

- 页面：`http://127.0.0.1:4173/redirect-batch`（侧边栏「批量追踪·值班」，
  或重定向链页右上角「批量追踪（发布值班）」），组件为
  `frontend/src/views/RedirectBatchView.vue`，真实请求引擎在
  `frontend/src/domain/redirect-trace.ts`。
- 批量追踪对所选批次**并发发起真实 `fetch`**（`redirect: 'follow'`、`cache: 'no-store'`），
  实际经过本机样例站的 302 链到达带固定 `data-marker` 的静态页，逐行显示
  **登记预期落点 / 浏览器最终实际落点 / 预期标记 → 实际标记 / 匹配或不符**，
  不存在任何模拟时间线。
- 批次结果可逐行「办结」或「办结全部匹配项」；不符链保持「待核」、无办结入口。
- 「生成交班清单并同步导航策略」把**仅核对一致的链**以其确切实际落点写入导航策略记录
  （带 `handoffChainKey` 绑定）。导航策略的「确认导航」由
  `frontend/src/domain/nav.ts` 的 `guardAction` + `frontend/src/data/handoff-store.ts`
  守卫：目标 URL 必须与某条允许交班链的确切落点逐字相同，且链绑定、稿件标识一致；
  填入错误链实际页面、登记预期页面或借用另一条链结果都会被拒绝、状态不变。

### 固定演练场景（仅限这一组本机样例）

单一事实源是 `tools/build-scenario.mjs`，运行后生成：

- `scenario/chains.json`：**140 条登记链**（与工作台「重定向链」模块的 140 条登记一致，
  生成文件 `frontend/src/data/redirect-scenario.generated.ts` 由 `seed.ts` 播种进
  localStorage，旧数据会自动迁移到该场景）；
- `scenario/site/land/*.html`：每条链的带固定标记静态落点页（141 个，含 c27 的登记页与错误页）；
- 样例服务器 `scenario/server.mjs` 监听 `http://127.0.0.1:8123`，每条链不同起点、
  两跳 302（`/go/<key>/start` → `/go/<key>/hop` → `/land/<page>.html`）。

批次构成：

| 批次 | 链 | 内容 | 结果 |
| --- | --- | --- | --- |
| 挑战批次 `challenge`（27 条，登记序号 1–27） | c01–c25 | 25 篇其他稿件 `ART-2026-001`–`ART-2026-025`，各一个入口 | 全部匹配，可办结/可交班 |
| | c26 | 同一稿件 `ART-2026-026`《北岭步道秋季开放指南》的**桌面读者入口** | 匹配（`MARK-ART26-DESKTOP-7Q` → `art26-desktop.html`），可随本次交班 |
| | c27 | 同稿 `ART-2026-026` 的**移动读者入口** | 登记落点 `art26-mobile.html`（`MARK-ART26-MOBILE-9K`），实际落到旧版页 `art26-mobile-wrong.html`（`MARK-ART26-MOBILE-WRONG-3X`）→ **不符·待核** |
| 普通批次 `normal`（3 条，序号 101–103） | n01–n03 | 三条全匹配链 | 追踪 → 同步 → 导航逐条确认全链路通过 |

批次结论卡片与「稿件入口齐套情况」清单明确写出：c26 正确入口作为独立链**可以随本次交班使用**；
但 `ART-2026-026` 两个入口只齐一个、仍缺一个有效入口，**交班清单不得列作整稿交齐**。

### 重叠闸门与请求瀑布

样例站对挑战批次前两条独立链 c01/c02 的起点提供闸门（`scenario/server.mjs`）：

- `POST /control/gate` body `{"mode":"manual","holdKeys":["c01","c02"]}`：命中起点的响应挂起；
- `GET /control/state`：查看 `arrivalCounts`、`heldKeys` 与闸门事件；
- `POST /control/release`：两条起点都到达后统一放行；
- `mode:"rendezvous"`：无人值守时两条起点到齐自动放行；`POST /control/reset` 清空日志与闸门。

规定演练由 `tools/verify/run-e2e.cjs` 自动完成：构建生产包 → 起样例站与 `vite preview`
（4173）→ 用全局 Playwright 的 Chromium 并经 CDP `Network.setCacheDisabled(true)` 关闭缓存
→ 断言追踪前 `/go|/land` 演练请求数为 0 → 挂起 c01/c02 起点 → 点击开始 27 条追踪 →
等两条起点请求都到达再放行 → 校验 CDP/服务端双重重叠证据与每条链 start→hop→landing 顺序 →
核对批次结果、办结、交班结论、26 条导航确认与 3 类对抗拒绝 → 普通批次 3 条全链路。

```bash
# 生成场景数据/静态页
make scenario            # 或 node tools/build-scenario.mjs

# 一键完整核验（含生产构建；约 1–2 分钟，37 项断言）
make verify              # 或 node tools/verify/run-e2e.cjs
SKIP_BUILD=1 make verify  # 已构建过 dist 时跳过构建

# 手动起环境后在浏览器操作
make sample              # 终端 1：样例站 :8123
make app-preview         # 终端 2：生产预览 :4173，打开 /redirect-batch
# 或：bash tools/start-drill.sh（同时起两个服务）
```

核验产物落在 `verification/`：`REPORT.md` + `summary.json`（逐项通过情况）、
`waterfall-challenge.html/.md` 与 `data/waterfall-*.json`（CDP 实测瀑布与重叠计算）、
`har/challenge.har`、`har/normal.har`（完整请求记录）、`data/batch-*.json`、
`data/nav-confirm-*.json`、`data/nav-adversarial-challenge.json`、`data/gate-challenge.json`、
`data/sample-request-log-challenge.json` 与 `screenshots/*.png`。
