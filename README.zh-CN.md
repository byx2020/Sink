# ⚡ Sink

[English](./README.md) | **简体中文**

**一个简单、快速、安全、带访问分析的无服务器链接缩短工具，100% 运行在 Cloudflare 上。**

[官网](https://sink.cool) · [文档](https://docs.sink.cool/zh-CN) · [API 参考](https://sink.cool/_docs/scalar)

<a href="https://trendshift.io/repositories/20331" target="_blank">
  <img
    src="https://trendshift.io/api/badge/repositories/20331"
    alt="miantiao-me/Sink | Trendshift"
    width="250"
    height="55"
  />
</a>
<a href="https://news.ycombinator.com/item?id=40843683" target="_blank">
  <img
    src="https://hackernews-badge.vercel.app/api?id=40843683"
    alt="Featured on Hacker News"
    width="250"
    height="55"
  />
</a>
<a href="https://hellogithub.com/repository/57771fd91d1542c7a470959b677a9944" target="_blank">
  <img
    src="https://abroad.hellogithub.com/v1/widgets/recommend.svg?rid=57771fd91d1542c7a470959b677a9944&claim_uid=qi74Zp23wYKeAVB&theme=neutral"
    alt="Featured｜HelloGitHub"
    width="250"
    height="55"
  />
</a>
<a href="https://www.uneed.best/tool/sink" target="_blank">
  <img
    src="https://www.uneed.best/POTW1.png"
    alt="Uneed Badge"
    width="250"
    height="55"
  />
</a>

[<img src="https://devin.ai/assets/deepwiki-badge.png" alt="DeepWiki" height="20"/>](https://deepwiki.com/miantiao-me/Sink)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare%20Workers-F69652?style=flat&logo=cloudflareworkers&logoColor=white)
![React](https://img.shields.io/badge/React%2019-61DAFB?style=flat&logo=react&logoColor=black)
![TanStack](https://img.shields.io/badge/TanStack%20Start-000000?style=flat)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white)
![shadcn/ui](https://img.shields.io/badge/shadcn%2Fui-000000?style=flat&logo=shadcnui&logoColor=white)
![License](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat)

![Hero](./public/image.png)

---

## ✨ 功能特性

- **🔗 URL 缩短：** 将你的 URL 压缩到最短长度。
- **📈 访问分析：** 监控链接访问数据并收集有洞察力的统计信息。
- **☁️ 无服务器：** 无需传统服务器即可部署。
- **🎨 自定义短码：** 支持个性化 slug、UTM 参数，并可通过配置开启大小写敏感的 slug 匹配。
- **🪄 AI 辅助：** 可选使用 Cloudflare Workers AI，根据目标 URL 生成 slug 与 OpenGraph 元数据。
- **⏰ 链接控制：** 设置过期时间、访问密码以及不安全链接警告页。
- **📱 智能路由：** 按访问设备或国家/地区重定向访客。
- **🖼️ 社交预览：** 自定义社交预览的标题、描述与图片。
- **📊 准实时分析：** 展示带实时城市脉冲与事件日志的交互式 3D/2D 地球仪，采用 10 秒分析轮询与客户端回放，而非 SSE 或 WebSocket。
- **🔲 二维码：** 为你的短链接生成二维码。
- **📦 导入/导出：** 通过 JSON 导入导出链接，通过 CSV 导出访问分析。
- **🌍 多语言：** 仪表盘与跳转页面完整支持 11 种语言的 i18n。

> [!TIP]
> **Sink 适合谁？**
>
> Sink 面向希望在 Cloudflare 上部署简单、自托管短链服务的**个人和小团队**。
>
> 如有专业/商业需求（托管服务、多用户、SLA 等），请使用 **[S.EE](https://sink.cool/see)**。

## 🪧 在线演示

前往 [Sink.Cool](https://sink.cool/dashboard) 体验在线演示，使用下方站点令牌登录：

```txt
Site Token: SinkCool
```

<details>
  <summary><b>界面截图</b></summary>
  <img alt="访问分析" src="./docs/public/images/sink.cool_dashboard.png"/>
  <img alt="短链列表" src="./docs/public/images/sink.cool_dashboard_links.png"/>
  <img alt="单条短链分析" src="./docs/public/images/sink.cool_dashboard_link_slug.png"/>
  <img alt="实时访问" src="./docs/public/images/sink.cool_dashboard_realtime.png"/>
</details>

## 🔀 姊妹版本

Sink 与 [Slite](https://github.com/miantiao-me/Slite) 是同一个链接管理与访问分析项目的两个姊妹版本：Sink 运行在 Cloudflare 无服务器平台，Slite 以本地 Node.js 24+/Docker 进程运行。两者尽可能保持功能、API 契约与文件组织相互兼容。两者都不是旧版遗留分支，Slite 也不是 Sink 的 fork 替代品。

## 🧱 技术栈

- **服务端**：[Nitro v3](https://v3.nitro.build/)，运行于 [Cloudflare Workers](https://workers.cloudflare.com/)（通过 [`cf`](https://developers.cloudflare.com/) 部署）
- **前端**：[React 19](https://react.dev/)、[TanStack Start](https://tanstack.com/start)、[TanStack Router](https://tanstack.com/router)、[TanStack Query](https://tanstack.com/query) 与 [Zustand](https://zustand-demo.pmnd.rs/)
- **UI 与图表**：[shadcn/ui](https://ui.shadcn.com/)（Base UI）、[Bklit UI](https://github.com/bklit/bklit-ui) 图表与 GlobeChart，以及 [Tailwind CSS v4](https://tailwindcss.com/)
- **数据库**：[Cloudflare D1](https://developers.cloudflare.com/d1/) 是权威链接存储；[Workers KV](https://developers.cloudflare.com/kv/) 作为写穿（write-through）读缓存
- **ORM**：[Drizzle ORM](https://orm.drizzle.team/)
- **分析引擎**：[Cloudflare Workers Analytics Engine](https://developers.cloudflare.com/analytics/)
- **对象存储**：[Cloudflare R2](https://developers.cloudflare.com/r2/)，用于可选的逻辑 JSON 快照与已上传资源
- **AI**：可选的 [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/)
- **工具链与文档**：[Vite+](https://viteplus.dev/) 与 [Fumadocs](https://fumadocs.dev/)

## 🚗 路线图 [进行中]

欢迎贡献与 PR。

- [x] 浏览器扩展 - [Sink Tool](https://github.com/zhuzhuyule/sink-extension)
- [x] Chrome 扩展 - [Sink Quick Shorten](https://chromewebstore.google.com/detail/sink-quick-shorten/emlojomjpenjgkaphajcokijobpkejih)
- [x] Raycast 扩展 - [Raycast-Sink](https://github.com/foru17/raycast-sink)
- [x] Apple 快捷指令 - [Sink Shortcuts](https://s.search1api.com/sink001)
- [x] 移动应用（iOS 与 Android）- [源码（`./app`）](./app) · [App Store](https://apps.apple.com/us/app/sink-link-shortener/id6824786849)
- [x] 增强的链接管理（基于 Cloudflare D1）
- [x] 分析能力增强（多链接筛选）
- [x] 仪表盘性能优化（无限加载）
- [x] API、迁移、备份与跳转测试

## 🏗️ 部署

> 视频教程：[点击观看](https://www.youtube.com/watch?v=MkU23U2VE9E)

使用 `cloudflare.config.ts` 与 `cf`，直接部署到带静态资源的 [Cloudflare Workers](https://docs.sink.cool/zh-CN/deployment/workers)。

## ⚒️ 配置

[配置文档](https://docs.sink.cool/zh-CN/configuration/)

## 🔌 API

[API 文档](https://docs.sink.cool/zh-CN/api/) · [公开演示实例的 Scalar 在线参考](https://sink.cool/_docs/scalar)

## 🤖 AI Skills

安装 Sink AI Skills，获得更强的编码辅助能力：

```bash
npx skills add miantiao-me/sink
```

本 Fork 另提供中文版技能说明：[`skills/sink/SKILL.zh-CN.md`](./skills/sink/SKILL.zh-CN.md)。

## 🧰 MCP

Sink 在 `POST /api/mcp` 提供内置 MCP 端点，使用官方 `@modelcontextprotocol/server` SDK v2：对现代客户端采用逐请求传输（per-request transport），对 2025 年代客户端采用无状态回退并返回 JSON 响应。

> 请将下方域名替换为你自己的实例，并使用实例环境变量中的 `SINK_SITE_TOKEN`（或旧版 `NUXT_SITE_TOKEN`）作为 Bearer 令牌。

```sh
claude mcp add --transport http sink https://sink.cool/api/mcp --header "Authorization: Bearer SinkCool"
```

任何支持自定义请求头 HTTP 传输的客户端都可以用同样的方式接入：

```json
{
  "mcpServers": {
    "sink": {
      "type": "http",
      "url": "https://sink.cool/api/mcp",
      "headers": {
        "Authorization": "Bearer SinkCool"
      }
    }
  }
}
```

它暴露的工具覆盖链接管理（list、search、read、count、tag、create、update、upsert、delete）以及访问分析读取（counters、按时间聚合的 views 与各维度 top 值）。完整列表见[集成文档](https://docs.sink.cool/zh-CN/integrations/)。

## 🙋🏻 常见问题

[常见问题](https://docs.sink.cool/zh-CN/faqs)

## 💖 致谢

1. [**Cloudflare**](https://www.cloudflare.com/)
2. [**Bklit UI**](https://github.com/bklit/bklit-ui)
3. [**Astroship**](https://astroship.web3templates.com/)
4. [**Tailark**](https://tailark.com/)

## 📄 许可证

[AGPL-3.0-only](LICENSE) © [miantiao-me](https://github.com/miantiao-me)

## ☕ 赞助

1. [在 X（Twitter）上关注作者](https://404.li/x)。
2. [在 GitHub 上成为赞助者](https://github.com/sponsors/miantiao-me)。

---

## 🔄 本 Fork 说明

本仓库（[byx2020/Sink](https://github.com/byx2020/Sink)）是上游 [miantiao-me/Sink](https://github.com/miantiao-me/Sink) 的中文部署分支，当前已迁移至上游 `v0.4.0`（React 19 + TanStack Start + Nitro v3 + Cloudflare Workers）。

- 界面与文档的简体中文已由上游内置提供（`i18n/locales/zh-CN/` 与 `docs/content/docs/**/*.zh-CN.mdx`），本 Fork 不再单独维护旧版界面/文档译稿。
- 本 Fork 额外保留的中文文件（Fork 自有，不修改上游文件）：`README.zh-CN.md`、`AGENTS.zh-CN.md`、`CODE_OF_CONDUCT.zh-CN.md`、`skills/sink/SKILL.zh-CN.md`。
- API 文档站（`/_docs/`、`/_docs/scalar`、`/_docs/swagger` 与 `/_docs/openapi.json`）的简体中文由 Fork 自有中间件与词典提供：`server/middleware/0.openapi-i18n.ts`、`server/i18n/openapi.zh-CN.json`，并由 `tests/openapi-i18n.spec.ts` 校验覆盖率；这些文件均在同步工作流的覆盖层列表中，不会随上游更新丢失。
- 迁移前的 `master`（基于上游 v0.2.10，含旧版全量中文翻译与 `wrangler.jsonc`）保存在标签 `backup/pre-v0.4.0-2026-12-23`。
- 部署到 Cloudflare Workers 时，请通过 `DEPLOY_*` 环境变量提供本 Fork 自己的 D1/KV/R2 资源配置，详见上游[升级与数据迁移](https://docs.sink.cool/zh-CN/deployment/upgrading)文档。
