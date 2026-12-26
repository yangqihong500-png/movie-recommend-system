# 片刻 · 电影推荐系统使用说明

Mac / Windows 运行 Next.js 页面和 Node.js API；通过 Tailscale SSH 隧道连接 CentOS 上的 MySQL，并使用离线 Spark ALS 导出的电影隐向量实现毫秒级 Fold-in 在线推理与实时滑动窗口趋势。

## 界面与评分逻辑

- **发现（主导航 1）**：纯粹电影展示与中英文检索（15 类类型胶囊 + 热度/高分切换），顶部集成紧凑 **「实时飙升」** 横条（可一键开启/暂停模拟流）。逛电影时点击任意海报，在**电影详情弹窗**内即可随手打分/撤销，并探索底部 **「喜欢这部的人也喜欢」** 4 部相似电影。
- **为你推荐（主导航 2）**：收口全部“为了更好推荐而打分”的动机。新用户未满 3 条评分时展示进度条与内嵌快速打分面板，保存即自动解锁推荐；已有推荐后，随时点 **「调教口味」** 补充评分并即时更新 Top-10（附带余弦相似度可解释理由，平滑 `tanh` 映射至 `(0.5, 5.0)`）。
- **我的评分（主导航 3）**：集中回顾与管理所有打过分的电影，顶部展示 **6 轴观影类型偏好 SVG 雷达图**、个人均分与星级分布；卡片上点星级即时修改、点垃圾桶即时撤销。
- **系统与实验（隐藏控制台，按 `Shift + D` 或点击左下角 `MovieLens · Spark ALS` 进入）**：包含 **实时流监控**（SSE 大屏）、**算法评估**（真实消融表 + 超参数 RMSE 折线图 + 平滑映射曲线）与 **历史用户**（ID `1–610` 离线推荐，亦支持 `/recommend?userId=1` 直达）。

## 日常启动

1. 终端 1 建立 SSH 隧道（输入虚拟机密码后保持打开）：
   ```bash
   npm run tunnel
   ```
2. 终端 2 启动前后端（Mac / Windows 通用）：
   ```bash
   npm start
   ```
3. 访问 http://localhost:3000 （API 健康检查：http://localhost:3001/api/health ）。

## 离线海报与算法入口

- **850 张离线海报**：已缓存在 `frontend/public/posters/{movieId}.jpg`（共 43 MB），答辩断网/无代理也能零裂图秒开；如需补拉/更新，可执行 `npm run movies:enrich` 后再跑 `npm run posters:cache`。
- **Scala / Spark 工程（`algorithm/`）**：
  - `MovieLensALS.scala`：离线训练（`rank=10, maxIter=10, regParam=0.2, seed=42`），过滤 `ratingCount < 10` 并排除已看电影，以 `truncate=true` 保留索引覆写 `recommend_result`，导出 9,724 部电影隐向量至 `app_item_factor`。
  - `PersonalRecommendation.scala`：单用户 Spark 全量重训入口（`RECOMMEND_ENGINE=spark` 或隐向量为空时启用）。
  - `RatingStreamProcessor.scala`：Spark 3.5.1 Structured Streaming 滑动窗口实时流作业（30s 水位线 + 5min/10s 滑动窗口）。

## 验证命令

```bash
npm run algorithm:eval   # 运行 12 组网格调优与 4 组消融实验
npm test                 # 11 项单元测试
npm run test:spark       # Spark 本地集成测试（JDK 11、Maven、Node.js 22+）
npm run build            # Next.js 生产构建
npm run verify:live      # 端到端接口与实时推荐验收（需隧道开启）
```
