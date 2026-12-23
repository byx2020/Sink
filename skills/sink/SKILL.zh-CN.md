---
name: sink
description: |
  Sink 短链接 API 操作指南（基于 OpenAPI）。适用于管理短链接：创建、查询、更新、删除、列出、导入、导出链接，配置智能路由、密码保护、不安全链接警告，以及导出访问分析。同时覆盖 AI 生成 slug 与 OpenGraph 元数据。
  Triggers: "create short link", "shorten URL", "delete link", "edit link", "list links", "export links", "import links", "link analytics", "export analytics", "AI slug", "AI OpenGraph", "geo routing", "创建短链接", "缩短 URL", "删除链接", "链接分析".
---

# Sink API

> 本文件为 `SKILL.md` 的简体中文译本，内容与英文原文一一对应；如有歧义，以英文原文为准。

Sink 是运行在 Cloudflare 上的链接缩短服务。通过 REST API 管理链接。

## 认证

所有端点均要求 Bearer 令牌认证：

```http
Authorization: Bearer YOUR_SITE_TOKEN
```

令牌即 `SINK_SITE_TOKEN` 环境变量（旧版为 `NUXT_SITE_TOKEN`）。

## 基础地址

```
https://your-sink-domain
```

## API 参考

### 创建链接

```http
POST /api/link/create
Content-Type: application/json

{
  "url": "https://example.com/long-url",
  "slug": "custom-slug",
  "comment": "optional note",
  "expiration": 1735689599,
  "apple": "https://apps.apple.com/app/id123",
  "google": "https://play.google.com/store/apps/details?id=com.example",
  "geo": {
    "US": "https://example.com/us"
  },
  "title": "Example Title",
  "description": "Example social preview description",
  "password": "optional-password",
  "redirectWithQuery": true
}
```

**必填**：`url`
**可选**：`slug`（省略时自动生成）、`comment`、`expiration`（Unix 时间戳）、`apple`（Apple 设备跳转地址）、`google`（Android 设备跳转地址）、`geo`（按国家/地区路由的映射）、`password`、`unsafe`、`title`、`description`、`image`、`cloaking`、`redirectWithQuery`、`proxy`

> 如果配置了 `SINK_SAFE_BROWSING_DOH`（或旧版 `NUXT_SAFE_BROWSING_DOH`）且未显式设置 `unsafe`，服务端会通过 DoH 自动检测并自动标记不安全链接。

**响应**（201）：

```json
{
  "link": {
    "id": "abc123",
    "url": "https://example.com/long-url",
    "slug": "custom-slug",
    "createdAt": 1718119809,
    "updatedAt": 1718119809
  },
  "shortLink": "https://your-domain/custom-slug"
}
```

**错误**：409（slug 已存在）

### 查询链接

```http
GET /api/link/query?slug=custom-slug
```

**响应**（200）：

```json
{
  "id": "abc123",
  "url": "https://example.com",
  "slug": "custom-slug",
  "createdAt": 1718119809,
  "updatedAt": 1718119809
}
```

**错误**：404（未找到）

### 编辑链接

```http
PUT /api/link/edit
Content-Type: application/json

{
  "slug": "existing-slug",
  "url": "https://new-url.com",
  "comment": "updated note"
}
```

**必填**：`slug`（指定要编辑的链接）、`url`
**可选**：其他需要更新的字段

> 未传入的字段会被清空，因此请提交完整记录。设置 `"password": ""` 可移除密码保护；省略 `password` 则保留原有密码。

**响应**（201）：与创建接口相同

**错误**：404（未找到）

### 删除链接

```http
POST /api/link/delete
Content-Type: application/json

{
  "slug": "slug-to-delete"
}
```

**响应**：200（空响应体）

### 列出链接

```http
GET /api/link/list?limit=20&cursor=abc123
```

**参数**：

- `limit`：最大 1024，默认 20
- `cursor`：上一次响应返回的分页游标

**响应**：

```json
{
  "keys": [],
  "list_complete": false,
  "cursor": "next-cursor"
}
```

### 导出链接

```http
GET /api/link/export
```

**响应**：

```json
{
  "version": "1.0",
  "exportedAt": "2024-01-01T00:00:00Z",
  "count": 100,
  "links": [],
  "list_complete": true
}
```

### 导入链接

```http
POST /api/link/import
Content-Type: application/json

{
  "links": [
    {"url": "https://example1.com", "slug": "ex1"},
    {"url": "https://example2.com", "slug": "ex2"}
  ]
}
```

**响应**：已导入的链接数组

### AI 生成 slug

```http
GET /api/link/ai?url=https://example.com/article
```

服务端可利用 URL 及提取的页面内容生成可读的 slug。

**响应**：

```json
{
  "slug": "ai-generated-slug"
}
```

### AI 生成 OpenGraph 元数据

```http
GET /api/link/og-ai?url=https://example.com/article&locale=en-US
```

根据 URL 及提取的页面内容，生成与指定语言环境匹配的 OpenGraph 标题与描述。

**响应**：

```json
{
  "title": "Example Article",
  "description": "A concise social preview description."
}
```

### 校验令牌

```http
GET /api/verify
```

校验站点令牌是否有效。

**响应**（200）：

```json
{
  "name": "Sink",
  "url": "https://sink.cool"
}
```

**错误**：401（令牌无效）

## 链接字段

| 字段                | 类型    | 必填 | 说明                                                                                   |
| ------------------- | ------- | ---- | -------------------------------------------------------------------------------------- |
| `url`               | string  | 是   | 目标 URL（最长 2048）                                                                  |
| `slug`              | string  | 否   | 自定义 slug（自动生成）                                                                |
| `comment`           | string  | 否   | 内部备注                                                                               |
| `expiration`        | number  | 否   | Unix 时间戳                                                                            |
| `apple`             | string  | 否   | iOS/macOS 跳转地址                                                                     |
| `google`            | string  | 否   | Android 跳转地址                                                                       |
| `geo`               | object  | 否   | 按国家/地区路由的映射，例如 `{ "US": "https://example.com/us" }`                        |
| `title`             | string  | 否   | 自定义标题（最长 256）                                                                 |
| `description`       | string  | 否   | 自定义描述                                                                             |
| `image`             | string  | 否   | 自定义图片路径                                                                         |
| `cloaking`          | boolean | 否   | 启用链接伪装                                                                           |
| `redirectWithQuery` | boolean | 否   | 将查询参数附加到目标 URL（覆盖全局 `SINK_REDIRECT_WITH_QUERY`）                         |
| `proxy`             | boolean | 否   | 启用反向代理模式                                                                       |
| `password`          | string  | 否   | 链接的访问密码                                                                         |
| `unsafe`            | boolean | 否   | 标记为不安全（跳转前显示警告页）                                                       |

## 分析端点

### 计数

```http
GET /api/stats/counters
```

### 指标

```http
GET /api/stats/metrics
```

### 访问量

```http
GET /api/stats/views
```

### 热力图

```http
GET /api/stats/heatmap
```

### 导出访问分析

```http
GET /api/stats/export?startAt=1717200000&endAt=1719791999&slug=custom-slug
```

返回 `text/csv`，包含 `slug`、`url`、`viewer`、`views` 与 `referer` 列。

## OpenAPI 文档

- JSON：`/_docs/openapi.json`
- Scalar UI：`/_docs/scalar`
- Swagger UI：`/_docs/swagger`

## cURL 示例

创建链接：

```bash
curl -X POST https://your-domain/api/link/create \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://github.com/example"}'
```

列出链接：

```bash
curl https://your-domain/api/link/list \
  -H "Authorization: Bearer YOUR_TOKEN"
```

删除链接：

```bash
curl -X POST https://your-domain/api/link/delete \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug": "my-slug"}'
```
