# Sink 仓库指南

带访问分析的自托管 URL 缩短服务，运行在 Cloudflare Workers 上（TanStack Start + React 19 + Nitro v3 + D1/KV/R2/Analytics Engine）。

> 本文件为 `AGENTS.md` 的简体中文译本，内容与英文原文一一对应；如有歧义，以英文原文为准。

## 非显而易见的约束

- 所有文档与代码注释使用英文编写。
- 使用 Node.js >=24 与 pnpm 12（以 `package.json` 为准）。根目录工具链统一由 Vite+ 提供（`vp`：Vite 8、Rolldown、带 `oxlint-tsgolint` 的 Oxlint、Oxfmt、Vitest 5）。不要在根包中添加 ESLint、Prettier 或独立的 Vitest。
- 工作区范围：根目录是 Cloudflare Workers 应用；`docs/`（`@sink/docs`，参见 `docs/AGENTS.md`）与 `extension/`（`@sink/extension`，参见 `extension/AGENTS.md`）是 pnpm 工作区包；`app/`（`@sink/app`，参见 `app/AGENTS.md`）是独立的 Expo 包，拥有自己的 `app/pnpm-workspace.yaml`。根目录的 `tsconfig.json`、Oxlint/Oxfmt 与 Vitest 均排除 `app/`、`docs/` 与 `extension/`，各子包需用各自的命令校验。
- 不要手工编辑 `src/components/ui/**`（shadcn Base UI）、`src/components/charts/**` 或 `src/components/shimmering-text.tsx`（内置的 Bklit UI 基础组件）；它们均被 Oxlint 与 Oxfmt 排除。
- 进行 UI 开发前先阅读 `DESIGN.md`（`src/styles/globals.css`、`src/components/ui/**` 与 `src/components/charts/**` 是权威依据）。不要在功能类中发明未记录的 token，也不要覆盖基础组件外观（圆角、边框、阴影、背景、字体、内边距、高度、交互状态）；对反复出现的例外情况，在 `src/components/ui/**` 之外构建应用自有的包装组件。操作列表使用 `DropdownMenu`，锚定内容使用 `Popover`，侧边栏导航使用 `SidebarMenu`/`SidebarMenuItem`/`SidebarMenuButton`。修改 token 或 `DESIGN.md` 后运行 `npx @google/design.md lint DESIGN.md`。
- `src/`、`server/` 与 `shared/` 中的所有导入均为显式导入（零框架自动导入）。Lucide 图标使用 `lucide-react`，品牌图标使用 `@icons-pack/react-simple-icons`。
- 应用表单放在专用的 `*Form.tsx` 组件中（`@tanstack/react-form` + Zod）。业务对话框放在专用的 `*Dialog.tsx` / `*Modal.tsx` 组件中（确认操作使用 `AlertDialog`，自适应任务流使用 `ResponsiveModal`）；不要把它们内联到无关组件里。
- 语言包 JSON 文件位于 `i18n/locales/<locale>/*.json`（在 `i18n/config.json` 中声明，由 `src/lib/i18n.ts` 加载，使用单花括号 `{var}` 插值）。按所属产品域组织 key，不要新增横切的 `ux`、`ui` 或 `messages` 命名空间。保持全部 11 种语言在模块、key 与占位符上对齐，并在修改后运行 `pnpm locales:check`。

## 命令与校验

```bash
pnpm install                              # 运行 build:map、gen:types 与 simple-git-hooks
pnpm dev                                  # 执行本地 D1 迁移 + 在 :7465 启动 Vite+ 开发服务器
pnpm build                                # 生产构建（8 GB 堆内存）-> .output/ 与 .cloudflare/output/v1/
pnpm preview                              # 通过 `cf dev` 本地预览 Worker
pnpm types:check                          # 根目录 fmt + lint（类型感知、警告即错误）+ 类型检查（`vp -C . check`）
pnpm lint:fix                             # 自动修复根目录 Oxlint 问题
pnpm fmt                                  # 使用 Oxfmt 格式化根目录文件
pnpm locales:check                        # 校验全部 11 个语言包保持一致
pnpm test --run                           # 完整根目录 Vitest 测试套件（非监听模式）
pnpm test --run tests/api/link.spec.ts    # 运行单个测试文件
pnpm test --run -t 'creates new link'     # 运行匹配名称的测试
pnpm check:extension                      # 扩展的类型检查、Oxfmt 与 Oxlint
pnpm test:extension                       # 扩展 Vitest 测试套件（支持文件/名称参数）
pnpm build:docs                           # 将 Fumadocs 静态导出到 docs/dist/client
```

- 仓库没有校验类 CI 工作流（只有 `issue-assistant.yml`）；完成前请在本地运行 `pnpm types:check`、相关测试与子包检查。
- 提交前钩子（`simple-git-hooks` + `lint-staged`）只对暂存文件运行 `vp lint --fix` 与 `vp fmt`，不能替代完整校验。
- 需要认证的测试会从 `.env` 读取 `SINK_SITE_TOKEN`（回退 `NUXT_SITE_TOKEN`）（模板见 `.env.example`）。

## 架构与注意事项

- `src/`（React 19 + TanStack Start/Router）：`/` 与 `__root.tsx` 采用 SSR 预渲染（`prerender.routes: ['/']`）；`/dashboard/**` 仅在客户端运行（`ssr: false`），`/dashboard` 重定向到 `/dashboard/links`。服务端状态使用 `@tanstack/react-query` + `apiFetch`（`src/lib/api.ts`），仅客户端状态使用 `zustand`（`src/stores/*`）。
- `server/`（Nitro v3 + H3 v2，`cloudflare_module` 预设）仅面向带静态资源的 Cloudflare Workers（不支持 Cloudflare Pages）。`shared/` 拥有跨运行时的 Zod schema、类型与工具函数（`#shared/...`）；禁止从 `server/**` 导入 `src/**`。
- 运行时环境变量使用 `SINK_*`，并在 `server/config/runtime.ts` 中保留 `NITRO_*` / `NUXT_PUBLIC_*` / `NUXT_*` 回退；公开配置由 `GET /api/config` 免认证提供。新增非敏感运行时变量时，也要将其加入 `cloudflare.config.ts` 的允许列表（`PUBLIC_RUNTIME_VAR_NAMES` / `SERVER_RUNTIME_VAR_NAMES`），以便 `cf deploy` 将其转发为 Worker 变量——切勿加入密钥（`SINK_SITE_TOKEN`、`SINK_WEBHOOK_SECRET`）。
- D1 是权威链接存储；KV 是写穿读缓存，并在 D1 完成 KV→D1 迁移前作为临时回退。始终通过 `server/utils/link-store.ts` 持久化链接；直接写 KV 会丢失权威数据。
- `shared/schemas/link.ts` 分别维护 create、edit、import、stored 与 legacy-KV 契约——不要合并它们，也不要移除旧版 KV 解析。
- `server/middleware/` 中的中间件顺序至关重要：`0.openapi.ts`（由于 Nitro 的 `defineRouteMeta` 仅支持静态字面量，该中间件把 Zod JSON Schema 注入 `/_docs/openapi.json`；修改已文档化的请求体时需同步更新）-> `1.redirect.ts`（优先解析公开短链接）-> `2.auth.ts`（对除 `GET /api/config` 之外的 `/api/**` 通过站点令牌或 Cloudflare Access 进行认证）-> `3.link-store-gate.ts`（在 KV→D1 迁移待完成期间拦截链接存储相关路由）。
- Worker 绑定（`DB`、`KV`、`ANALYTICS`、`ANALYTICS_SQL`、`AI`、`R2`、`ASSETS`）在 `cloudflare.config.ts` 中声明；修改绑定后运行 `pnpm gen:types` 重新生成 `.cloudflare/types/index.d.ts`。
- `/dashboard/realtime` 有意采用伪实时实现（10 秒轮询 + 在 Bklit `GlobeChart` 上约每秒 1 个事件的有界客户端回放队列）；不要改用 SSE 或 WebSocket。
- OpenAPI 文档通过 `/_docs/openapi.json`、`/_docs/scalar` 与 `/_docs/swagger` 提供。

## 数据库与部署

```bash
pnpm db:generate         # Drizzle schema：server/database/schema.ts -> drizzle/
pnpm db:migrate:local    # 通过 cf 将迁移应用到本地 D1（.wrangler/state）
pnpm db:migrate:remote   # 修改远程 D1（需要 DEPLOY_D1_DATABASE_ID）
```

- 每当 `server/database/schema.ts` 变化时，提交生成的 `drizzle/` 迁移文件；测试会自动应用 `drizzle/`。优先使用 Drizzle ORM 而非原生 D1 SQL，除非 Drizzle 无法表达该操作或必须保留原子迁移模式。
- `pnpm deploy` 会执行 `pnpm db:migrate:remote && cf deploy --prebuilt`。请将 `pnpm deploy` 与 `pnpm db:migrate:remote` 视为会修改生产环境的操作——执行前先询问，或在本地使用 `cf deploy --prebuilt --dry-run`。

## 测试注意事项

- Vitest 通过 `@cloudflare/vitest-plugin` 针对 `cloudflare.config.ts` 运行，所有测试共享一个 Worker（`isolate: false`、`maxWorkers: 1`）；`tests/setup.ts` 会 stub 仅远程可用的 `ANALYTICS_SQL` 并应用 `drizzle/` 迁移。
- Worker/API 测试执行由 `pnpm build` 构建出的 `.output/server/worker.mjs`。在修改 `server/` 或 `cloudflare.config.ts` 之后，运行 Worker 测试前务必先执行 `pnpm build`，否则测试会命中过期的构建产物。
- 使用 `tests/utils.ts` 中的唯一 slug 与清理辅助函数；切勿将共享状态的测试套件标记为并发执行。

## 生成物与被忽略的产物

- `pnpm install` 会重新生成 `public/countries.geojson`（`build:map`）与 `.cloudflare/types/index.d.ts`（`gen:types`）。
- `pnpm build` 会重新生成 `.output/`、`.cloudflare/output/v1/` 与 `src/routeTree.gen.ts`。
- `pnpm build:testimonials` 会修改受版本控制的 `src/data/testimonials.json`（依赖网络且顺序随机）；不要随意运行。
