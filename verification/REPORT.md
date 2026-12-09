# 重定向批量追踪 · 演练核验报告

- 生成时间：2026-12-09T16:56:09.075Z
- 浏览器：141.0.7390.37（headless Chromium，CDP `Network.setCacheDisabled` 关闭缓存）
- 生产页面：http://127.0.0.1:4173（`npm run build` 产物 + vite preview）
- 本机样例站：http://127.0.0.1:8123（140 条固定链，每条不同起点，真实 302 到带固定标记静态页）
- 核验结论：**37/37 项通过，全部通过**

## 逐项核对

| 结果 | 核对项 | 证据/细节 |
| --- | --- | --- |
| ✅ | 追踪前演练地址请求数为零 | CDP 记录到 0 条 /go\|/land 请求 |
| ✅ | 两条独立链起点均已到达样例站 | arrivalCounts={"c01":1,"c02":1} held=["c01","c02"] |
| ✅ | 放行前 c01/c02 起点请求均已由浏览器发出 | c01=24 c02=25 |
| ✅ | 放行前两条起点响应均被挂起（CDP 无 responseReceived） | c01.responseSeq=null c02.responseSeq=null |
| ✅ | 挑战批次渲染 27 条 | rows=27 |
| ✅ | 26 条链核对匹配（25 其他稿件 + c26 同稿桌面入口） | match=26；含 c26=true；c27 verdict=mismatch |
| ✅ | c27（ART-2026-026 移动入口）唯一不符并保持待核 | c27 expected=http://127.0.0.1:8123/land/art26-mobile.html actual=http://127.0.0.1:8123/land/art26-mobile-wrong.html |
| ✅ | c26 桌面入口预期与实际一致且指向 desktop 标记页 | http://127.0.0.1:8123/land/art26-desktop.html |
| ✅ | 每条链都显示预期落点与实际落点（无空值） | all populated |
| ✅ | 不符行在界面上可被值班员一眼识别（data-verdict=mismatch + 红色行样式类） | batch-row-27.row-mismatch |
| ✅ | 服务端闸门记录：c01/c02 都到达挂起后才统一放行 | event indexes arrive c01=2 c02=3 release c01=4 c02=5 |
| ✅ | 服务端挂起区间证明两条起点响应真实重叠 | c01 held 21.5ms，c02 held 20.6ms，重叠 20.5ms |
| ✅ | 两条独立链起点存在真实请求重叠（CDP 区间重叠>0 且双发送先于双响应） | overlapMs=23.38 bothSentFirst=true |
| ✅ | c01 自身按 start→hop→landing 顺序发生 | start → hop → landing |
| ✅ | c02 自身按 start→hop→landing 顺序发生 | start → hop → landing |
| ✅ | c27 同样按 start→hop→实际错误落点 顺序发生 | start → hop → landing |
| ✅ | 全部演练请求均未走浏览器缓存 | diskCacheHits=0 |
| ✅ | 页面无未捕获 JS 错误 |  |
| ✅ | 26 条匹配链办结后重定向登记状态为已确认（抽查 c01/c02/c03/c25/c26） | c01=已确认，c02=已确认，c03=已确认，c25=已确认，c26=已确认 |
| ✅ | 错误链 c27 保持待确认（待核），未被办结 | c27.status=待确认 |
| ✅ | 批次结果说清同稿正确桌面入口 c26 可随本次交班使用 | 结论卡片包含 c26 可用说明 |
| ✅ | 批次结果明确 ART-2026-026 仍缺入口、不得列整稿交齐 | ART-2026-026《北岭步道秋季开放指南》211缺入口 · 不得整稿交齐 |
| ✅ | 稿件齐套清单包含 26 个稿件行（25 单入口 + ART-026） | article rows=26 |
| ✅ | ART-2026-026 清单行标记 data-complete=false | data-complete=false |
| ✅ | 最终结论声明导航守卫会拦截错误页面/借用结果 | final-statement |
| ✅ | 导航策略已写入 26 条交班导航记录（绑定 chainKey 与确切落点） | runs=1 |
| ✅ | 导航守卫拒绝：art26-mobile-wrong.html（ART-2026-026） | 提示="目标URL是不符链 c27（稿件 ART-2026-026 的移动读者入口）实际去到的页面；该链落点与登记不符、保持待核，不能用于交班确认"；状态=草稿 |
| ✅ | 导航守卫拒绝：c01.html（ART-2026-026） | 提示="导航记录稿件标识为 ART-2026-026，而该确切落点属于稿件 ART-2026-001 的链 c01；借用另一条链的结果不能办结"；状态=草稿 |
| ✅ | 导航守卫拒绝：art26-mobile.html（ART-2026-026） | 提示="目标URL是不符链 c27 登记的预期落点，但该链真实跳转结果与登记不符、未通过核对，不能据此确认导航"；状态=草稿 |
| ✅ | 导航页存在 26 条绑定交班链的待确认记录 | count=26 |
| ✅ | 26 条允许交班链在导航策略逐条确认后全部「已确认」 | confirmed=26/26 |
| ✅ | 每条导航确认使用的目标URL就是批次核对的确切落点 | c26 url=http://127.0.0.1:8123/land/art26-desktop.html |
| ✅ | 普通批次渲染 3 条 | rows=3 |
| ✅ | 普通批次 3 条全部匹配且落点/标记一致 | n01:match，n02:match，n03:match |
| ✅ | 普通批次每条链均按 start→hop→landing 真实顺序完成 | n01:start>hop>landing n02:start>hop>landing n03:start>hop>landing |
| ✅ | 普通批次页面无 JS 错误 |  |
| ✅ | 普通批次 3 条链从追踪到导航确认全部办结 | n01=已确认，n02=已确认，n03=已确认 |

## 瀑布与重叠
- c01/c02 起点 CDP 区间重叠：**23.38 ms**；双发送先于双响应：true
- 挑战批次采集演练请求 81 条（27 链 × start/hop/landing）。
- 可视化瀑布：[waterfall-challenge.html](./waterfall-challenge.html)；明细：[waterfall-challenge.md](./waterfall-challenge.md)；HAR：[har/challenge.har](./har/challenge.har)

## 产物清单
- `verification/har/challenge.har`
- `verification/har/normal.har`
- `verification/waterfall-challenge.html`
- `verification/waterfall-challenge.md`
- `verification/data/waterfall-challenge.json`
- `verification/waterfall-normal.md`
- `verification/data/waterfall-normal.json`
- `verification/data/batch-challenge-dom.json`
- `verification/data/batch-normal-dom.json`
- `verification/data/nav-confirm-challenge.json`
- `verification/data/nav-adversarial-challenge.json`
- `verification/data/nav-confirm-normal.json`
- `verification/screenshots/challenge-batch-result.png`
- `verification/screenshots/challenge-c27-mismatch-row.png`
- `verification/screenshots/challenge-c27-verdict.png`
- `verification/screenshots/challenge-handoff-conclusion.png`
- `verification/screenshots/nav-challenge-confirmed.png`
- `verification/screenshots/normal-batch-result.png`
- `verification/screenshots/nav-normal-confirmed.png`
- `verification/data/gate-challenge.json`
- `verification/data/sample-request-log-challenge.json`