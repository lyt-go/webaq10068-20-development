# 样例请求瀑布记录（challenge）

- 采集方式：Chromium CDP `Network.*` 事件 + Playwright HAR；CDP `Network.setCacheDisabled(true)` 关闭缓存
- 演练链请求总数：81
- 前两条独立链起点重叠：CDP 时间区间重叠 23.38 ms；事件顺序证据=true
  - c01 start：sentSeq=24 responseSeq=95 status=302
  - c02 start：sentSeq=25 responseSeq=96 status=302

| # | 链 | 阶段 | 状态 | 发送序号 | 响应序号 | URL |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | c01 | start | 302 | 24 | 95 | http://127.0.0.1:8123/go/c01/start |
| 2 | c02 | start | 302 | 25 | 96 | http://127.0.0.1:8123/go/c02/start |
| 3 | c03 | start | 302 | 26 | 51 | http://127.0.0.1:8123/go/c03/start |
| 4 | c04 | start | 302 | 27 | 52 | http://127.0.0.1:8123/go/c04/start |
| 5 | c05 | start | 302 | 28 | 53 | http://127.0.0.1:8123/go/c05/start |
| 6 | c06 | start | 302 | 29 | 54 | http://127.0.0.1:8123/go/c06/start |
| 7 | c07 | start | 302 | 30 | 55 | http://127.0.0.1:8123/go/c07/start |
| 8 | c08 | start | 302 | 31 | 56 | http://127.0.0.1:8123/go/c08/start |
| 9 | c09 | start | 302 | 32 | 57 | http://127.0.0.1:8123/go/c09/start |
| 10 | c10 | start | 302 | 33 | 58 | http://127.0.0.1:8123/go/c10/start |
| 11 | c11 | start | 302 | 34 | 59 | http://127.0.0.1:8123/go/c11/start |
| 12 | c12 | start | 302 | 35 | 60 | http://127.0.0.1:8123/go/c12/start |
| 13 | c13 | start | 302 | 36 | 61 | http://127.0.0.1:8123/go/c13/start |
| 14 | c14 | start | 302 | 37 | 62 | http://127.0.0.1:8123/go/c14/start |
| 15 | c15 | start | 302 | 38 | 63 | http://127.0.0.1:8123/go/c15/start |
| 16 | c16 | start | 302 | 39 | 64 | http://127.0.0.1:8123/go/c16/start |
| 17 | c17 | start | 302 | 40 | 65 | http://127.0.0.1:8123/go/c17/start |
| 18 | c18 | start | 302 | 41 | 66 | http://127.0.0.1:8123/go/c18/start |
| 19 | c19 | start | 302 | 42 | 67 | http://127.0.0.1:8123/go/c19/start |
| 20 | c20 | start | 302 | 43 | 68 | http://127.0.0.1:8123/go/c20/start |
| 21 | c21 | start | 302 | 44 | 69 | http://127.0.0.1:8123/go/c21/start |
| 22 | c22 | start | 302 | 45 | 70 | http://127.0.0.1:8123/go/c22/start |
| 23 | c23 | start | 302 | 46 | 71 | http://127.0.0.1:8123/go/c23/start |
| 24 | c24 | start | 302 | 47 | 72 | http://127.0.0.1:8123/go/c24/start |
| 25 | c25 | start | 302 | 48 | 73 | http://127.0.0.1:8123/go/c25/start |
| 26 | c26 | start | 302 | 49 | 74 | http://127.0.0.1:8123/go/art26-desktop/start |
| 27 | c27 | start | 302 | 50 | 75 | http://127.0.0.1:8123/go/art26-mobile/start |
| 28 | c03 | hop | 302 | 51 | 76 | http://127.0.0.1:8123/go/c03/hop |
| 29 | c04 | hop | 302 | 52 | 77 | http://127.0.0.1:8123/go/c04/hop |
| 30 | c05 | hop | 302 | 53 | 78 | http://127.0.0.1:8123/go/c05/hop |
| 31 | c06 | hop | 302 | 54 | 79 | http://127.0.0.1:8123/go/c06/hop |
| 32 | c07 | hop | 302 | 55 | 80 | http://127.0.0.1:8123/go/c07/hop |
| 33 | c08 | hop | 302 | 56 | 81 | http://127.0.0.1:8123/go/c08/hop |
| 34 | c09 | hop | 302 | 57 | 82 | http://127.0.0.1:8123/go/c09/hop |
| 35 | c10 | hop | 302 | 58 | 83 | http://127.0.0.1:8123/go/c10/hop |
| 36 | c11 | hop | 302 | 59 | 84 | http://127.0.0.1:8123/go/c11/hop |
| 37 | c12 | hop | 302 | 60 | 85 | http://127.0.0.1:8123/go/c12/hop |
| 38 | c13 | hop | 302 | 61 | 86 | http://127.0.0.1:8123/go/c13/hop |
| 39 | c14 | hop | 302 | 62 | 87 | http://127.0.0.1:8123/go/c14/hop |
| 40 | c15 | hop | 302 | 63 | 88 | http://127.0.0.1:8123/go/c15/hop |
| 41 | c16 | hop | 302 | 64 | 89 | http://127.0.0.1:8123/go/c16/hop |
| 42 | c17 | hop | 302 | 65 | 90 | http://127.0.0.1:8123/go/c17/hop |
| 43 | c18 | hop | 302 | 66 | 91 | http://127.0.0.1:8123/go/c18/hop |
| 44 | c19 | hop | 302 | 67 | 92 | http://127.0.0.1:8123/go/c19/hop |
| 45 | c20 | hop | 302 | 68 | 93 | http://127.0.0.1:8123/go/c20/hop |
| 46 | c21 | hop | 302 | 69 | 94 | http://127.0.0.1:8123/go/c21/hop |
| 47 | c22 | hop | 302 | 70 | 97 | http://127.0.0.1:8123/go/c22/hop |
| 48 | c23 | hop | 302 | 71 | 98 | http://127.0.0.1:8123/go/c23/hop |
| 49 | c24 | hop | 302 | 72 | 99 | http://127.0.0.1:8123/go/c24/hop |
| 50 | c25 | hop | 302 | 73 | 100 | http://127.0.0.1:8123/go/c25/hop |
| 51 | c26 | hop | 302 | 74 | 101 | http://127.0.0.1:8123/go/art26-desktop/hop |
| 52 | c27 | hop | 302 | 75 | 102 | http://127.0.0.1:8123/go/art26-mobile/hop |
| 53 | c03 | landing | 200 | 76 | 103 | http://127.0.0.1:8123/land/c03.html |
| 54 | c04 | landing | 200 | 77 | 104 | http://127.0.0.1:8123/land/c04.html |
| 55 | c05 | landing | 200 | 78 | 105 | http://127.0.0.1:8123/land/c05.html |
| 56 | c06 | landing | 200 | 79 | 106 | http://127.0.0.1:8123/land/c06.html |
| 57 | c07 | landing | 200 | 80 | 109 | http://127.0.0.1:8123/land/c07.html |
| 58 | c08 | landing | 200 | 81 | 110 | http://127.0.0.1:8123/land/c08.html |
| 59 | c09 | landing | 200 | 82 | 118 | http://127.0.0.1:8123/land/c09.html |
| 60 | c10 | landing | 200 | 83 | 115 | http://127.0.0.1:8123/land/c10.html |
| 61 | c11 | landing | 200 | 84 | 116 | http://127.0.0.1:8123/land/c11.html |
| 62 | c12 | landing | 200 | 85 | 117 | http://127.0.0.1:8123/land/c12.html |
| 63 | c13 | landing | 200 | 86 | 119 | http://127.0.0.1:8123/land/c13.html |
| 64 | c14 | landing | 200 | 87 | 120 | http://127.0.0.1:8123/land/c14.html |
| 65 | c15 | landing | 200 | 88 | 121 | http://127.0.0.1:8123/land/c15.html |
| 66 | c16 | landing | 200 | 89 | 123 | http://127.0.0.1:8123/land/c16.html |
| 67 | c17 | landing | 200 | 90 | 122 | http://127.0.0.1:8123/land/c17.html |
| 68 | c18 | landing | 200 | 91 | 124 | http://127.0.0.1:8123/land/c18.html |
| 69 | c19 | landing | 200 | 92 | 126 | http://127.0.0.1:8123/land/c19.html |
| 70 | c20 | landing | 200 | 93 | 125 | http://127.0.0.1:8123/land/c20.html |
| 71 | c21 | landing | 200 | 94 | 130 | http://127.0.0.1:8123/land/c21.html |
| 72 | c01 | hop | 302 | 95 | 127 | http://127.0.0.1:8123/go/c01/hop |
| 73 | c02 | hop | 302 | 96 | 128 | http://127.0.0.1:8123/go/c02/hop |
| 74 | c22 | landing | 200 | 97 | 129 | http://127.0.0.1:8123/land/c22.html |
| 75 | c23 | landing | 200 | 98 | 132 | http://127.0.0.1:8123/land/c23.html |
| 76 | c24 | landing | 200 | 99 | 131 | http://127.0.0.1:8123/land/c24.html |
| 77 | c25 | landing | 200 | 100 | 133 | http://127.0.0.1:8123/land/c25.html |
| 78 | c26 | landing | 200 | 101 | 134 | http://127.0.0.1:8123/land/art26-desktop.html |
| 79 | c27 | landing | 200 | 102 | 135 | http://127.0.0.1:8123/land/art26-mobile-wrong.html |
| 80 | c01 | landing | 200 | 127 | 155 | http://127.0.0.1:8123/land/c01.html |
| 81 | c02 | landing | 200 | 128 | 156 | http://127.0.0.1:8123/land/c02.html |

- 链 c01 阶段顺序：start → hop → landing；合法顺序=true
- 链 c02 阶段顺序：start → hop → landing；合法顺序=true
- 链 c27 阶段顺序：start → hop → landing；合法顺序=true