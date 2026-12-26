# 片刻 · 电影推荐系统（《大数据技术实践》课程设计）

基于 **Next.js + Express + MySQL + HDFS + Spark ALS + Spark Structured Streaming** 的全栈电影推荐系统，主界面保持极致纯粹的消费级产品体验，答辩/实验监控能力收敛至隐藏控制台（`Shift + D` 或左下角 `MovieLens · Spark ALS`）。

## 清晰的产品信息架构

- **主导航（仅 3 项，桌面侧栏与手机底栏一致）**：
  1. **发现**：纯粹电影浏览与检索（中英文搜索、15 类中文类型筛选、热度/高分切换、850 张离线本地高清海报），首页顶部保留紧凑的 **「实时飙升」** 5 列实时流榜单；卡片上不堆叠打分控件，点击海报打开详情弹窗即可查看简介、**随手评分**并探索 **4 部相似电影**。
  2. **为你推荐**：统一收口“调教推荐口味”动机——新用户未满 3 部评分时直接内嵌快速打分与 `0/3 → 3/3` 解锁进度条；满 3 部后由 **ALS Fold-in 在线引擎** 毫秒级生成 Top-10 专属推荐并附带**可解释推荐理由**（如 `因《黑客帝国》5.0分`），右上角提供 **「调教口味」** 抽屉随时补充评分并一键重算。
  3. **我的评分**：个人观影档案与统计汇总——顶部展示 **6 轴观影类型偏好 SVG 雷达图** 与星级分布条，下方支持直接修改星级或一键撤销（实时同步触发推荐更新提示）。
- **隐藏控制台「系统与实验」（`Shift + D` 或左下角低调按钮）**：
  - **实时流监控**：5 分钟滑动窗口 + SSE 每秒推送 + 模拟评分流开关（`2/s`、`5/s`）、4 KPI 卡、60 秒吞吐量 SVG 面积图、类型热度、Top-10 飙升榜（`▲ / ▼ / NEW`）与实时事件流日志；同时提供 `RatingStreamProcessor.scala`（Spark 3.5.1 Structured Streaming）接入能力。
  - **算法评估**：真实 MovieLens 80/20 划分离线评估看板（4 组消融对比表、12 组 `rank × regParam` RMSE 调优折线图、硬截断 vs 分段 $C^1$ 平滑 `tanh` 曲线对比、Fold-in 实测耗时与 Top-10 一致度 `95.0%`）。
  - **历史用户**：MovieLens 历史用户 `1–610` 离线推荐查询（直达地址 `/recommend?userId=1`）。

## 常用命令

```bash
npm ci && npm --prefix frontend ci   # 安装依赖
npm run tunnel                       # 建立 Tailscale SSH 隧道
npm run db:setup                     # 建表、索引与基础数据导入
npm run algorithm:deploy             # 编译打包 JAR 并同步至虚拟机
npm run algorithm:eval               # 运行 ALS 网格调优与消融实验
npm run movies:enrich -- --limit=500 # 拉取 TMDB 海报与中文资料
npm run posters:cache                # 将海报离线缓存至 frontend/public/posters/
npm test                             # 运行 11 项单元测试
npm run test:spark                   # Spark 本地集成测试（JDK 11、Maven、Node.js 22+）
npm run build                        # 构建 Next.js 生产包
npm start                            # 一键启动前后端（Mac / Windows 通用）
```

## 实时排行榜验证

在项目根目录运行 `npm run test:spark`。脚本编译当前 Scala 作业，在本机启动 Spark 3.5.1，使用临时 TCP 端口、HTTP 回调和独立检查点。测试无需连接 MySQL 或 HDFS。七批固定事件覆盖单片去重、跨批累计、同分排序、迟到事件、窗口边界、前十截断和旧数据淘汰。

Spark 每 10 秒滑动一次，以包含最新事件的最早结束窗口为准。每个窗口按电影编号保存更新后的累计值，先统计窗口内所有评分，再按评分次数降序、均分降序、电影编号升序取前十。Node 拒绝含重复电影编号的快照，最后一份有效快照满 30 秒后回退到本地榜单。

接入已有环境时，需要重启使用新版代码的 Node 服务，并让流作业加载新 JAR。Socket 源无法重放历史事件，重新启动流作业时请为 STREAM_CHECKPOINT_DIR 指定新的空目录，等待新评分累积。默认未启用 TCP 桥时，界面继续使用 Node 本地统计。
