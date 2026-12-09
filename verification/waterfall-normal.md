# 样例请求瀑布记录（normal）

- 采集方式：Chromium CDP `Network.*` 事件 + Playwright HAR；CDP `Network.setCacheDisabled(true)` 关闭缓存
- 演练链请求总数：9

| # | 链 | 阶段 | 状态 | 发送序号 | 响应序号 | URL |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | n01 | start | 302 | 18 | 21 | http://127.0.0.1:8123/go/n01/start |
| 2 | n02 | start | 302 | 19 | 22 | http://127.0.0.1:8123/go/n02/start |
| 3 | n03 | start | 302 | 20 | 23 | http://127.0.0.1:8123/go/n03/start |
| 4 | n01 | hop | 302 | 21 | 24 | http://127.0.0.1:8123/go/n01/hop |
| 5 | n02 | hop | 302 | 22 | 25 | http://127.0.0.1:8123/go/n02/hop |
| 6 | n03 | hop | 302 | 23 | 26 | http://127.0.0.1:8123/go/n03/hop |
| 7 | n01 | landing | 200 | 24 | 30 | http://127.0.0.1:8123/land/n01.html |
| 8 | n02 | landing | 200 | 25 | 29 | http://127.0.0.1:8123/land/n02.html |
| 9 | n03 | landing | 200 | 26 | 27 | http://127.0.0.1:8123/land/n03.html |

- 链 n01 阶段顺序：start → hop → landing；合法顺序=true
- 链 n02 阶段顺序：start → hop → landing；合法顺序=true
- 链 n03 阶段顺序：start → hop → landing；合法顺序=true