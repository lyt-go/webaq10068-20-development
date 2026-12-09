.PHONY: install frontend build scenario sample app-build app-preview verify drill

install:
	cd frontend && npm ci

frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

# 生成 140 条重定向登记、27 条挑战批次、3 条普通批次与本机静态标记页
scenario:
	node tools/build-scenario.mjs

# 启动本机自有站重定向样例服务器（127.0.0.1:8123，含重叠闸门与 /control 接口）
sample:
	node scenario/server.mjs

app-build:
	cd frontend && npm run build

# 以生产构建方式启动工作台（127.0.0.1:4173）
app-preview:
	cd frontend && npm run preview -- --port 4173 --host 127.0.0.1

# 一键演练核验：构建生产包 -> 起样例站与预览 -> 关闭缓存的 Chromium 跑完全部断言
verify:
	node tools/verify/run-e2e.cjs

# 同时启动样例站与生产预览（两个前台进程，Ctrl-C 结束）
drill:
	bash tools/start-drill.sh
