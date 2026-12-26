#!/usr/bin/env node
import {
  MANUAL_REASON_LABELS,
  OVERLAY_FILES,
  PROTECTED_PATHS,
  UPSTREAM_REPOSITORY,
  manualReasonLabels,
} from './lib.mjs'

const env = process.env
const meta = {
  kind: env.RENDER_KIND || 'summary',
  status: env.STATUS || 'unknown',
  reason: env.REASON || '',
  targetRef: env.TARGET_REF || '',
  targetCommit: env.TARGET_COMMIT || '',
  targetVersion: env.TARGET_VERSION || '',
  baseVersion: env.BASE_VERSION || '',
  baseCommit: env.BASE_COMMIT || '',
  channel: env.CHANNEL || 'stable',
  semverType: env.SEMVER_TYPE || '',
  semverLabel: env.SEMVER_LABEL || env.SEMVER_TYPE || '',
  upstreamCommits: env.UPSTREAM_COMMITS || '0',
  filesChanged: env.FILES_CHANGED || '0',
  linesChanged: env.LINES_CHANGED || '0',
  additions: env.ADDITIONS || '0',
  deletions: env.DELETIONS || '0',
  thresholdFiles: env.THRESHOLD_FILES || '80',
  thresholdLines: env.THRESHOLD_LINES || '3000',
  manualReasons: (env.MANUAL_REASONS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
  autoMergeRequested: env.AUTO_MERGE_REQUESTED === 'true',
  autoMergeEligible: env.AUTO_MERGE_ELIGIBLE === 'true',
  branch: env.BRANCH || '',
  prNumber: env.PR_NUMBER || '',
  headSha: env.HEAD_SHA || '',
  runUrl: env.RUN_URL || '',
  planResult: env.PLAN_RESULT || '',
  prepareResult: env.PREPARE_RESULT || '',
  validateResult: env.VALIDATE_RESULT || '',
  mergeResult: env.MERGE_RESULT || '',
  failedChecks: env.FAILED_CHECKS || '',
}

function short(commit) {
  return commit ? String(commit).slice(0, 12) : '—'
}

function version(value) {
  return value ? `v${value}` : 'unknown'
}

function autoMergeText() {
  if (meta.autoMergeEligible) return '✅ 有资格（全部校验通过后自动合并）'
  if (!meta.autoMergeRequested) return '⏸ 未启用（本次运行关闭了自动合并）'
  if (meta.manualReasons.length > 0) {
    return `🖐 仅人工审查后合并：${manualReasonLabels(meta.manualReasons).join('；')}`
  }
  return '🖐 需人工审查后合并'
}

function manualReasonsSection() {
  if (meta.manualReasons.length === 0) return ''
  return [
    '### 需人工审查的原因',
    '',
    ...meta.manualReasons.map(
      (reason) => `- \`${reason}\`：${MANUAL_REASON_LABELS[reason] || reason}`,
    ),
    '',
  ].join('\n')
}

function summaryTable() {
  return [
    '| 项目 | 值 |',
    '| --- | --- |',
    `| 上游目标 | \`${meta.targetRef || '—'}\`（commit \`${short(meta.targetCommit)}\`，package ${version(meta.targetVersion)}） |`,
    `| 当前 master 基线 | ${version(meta.baseVersion)}（commit \`${short(meta.baseCommit)}\`） |`,
    `| 同步通道 | \`${meta.channel}\` |`,
    `| 版本变化 | ${meta.semverLabel || meta.semverType || '—'}（\`${meta.semverType || 'unknown'}\`） |`,
    `| 上游新增提交 | ${meta.upstreamCommits} |`,
    `| 变更规模 | ${meta.filesChanged} 个文件，+${meta.additions} / -${meta.deletions}（共 ${meta.linesChanged} 行） |`,
    `| 自动合并 | ${autoMergeText()} |`,
  ].join('\n')
}

function renderPrBody() {
  return [
    `## 上游同步 PR：\`${meta.targetRef}\``,
    '',
    '> 此 PR 由 `.github/workflows/sync-sink-upstream.yml` 自动创建或更新。所有上游同步变更都必须经过本 PR 的校验流程；工作流不会直接向 `master` 推送。',
    '',
    summaryTable(),
    '',
    manualReasonsSection(),
    '### 保留的 Fork 自有覆盖层',
    '',
    '同步分支从上游 Release 树开始构建，再叠加 `master` 上的 Fork 自有文件；以下文件不会因上游更新而丢失：',
    '',
    ...OVERLAY_FILES.map((path) => `- \`${path}\``),
    '- `README.md` 中的语言切换行 `**English** | [简体中文](./README.zh-CN.md)`（其余内容跟随上游）',
    ...PROTECTED_PATHS.map(
      (path) => `- 受保护路径 \`${path}/**\`（始终取自 master，不随上游改动）`,
    ),
    '',
    '### 校验门禁',
    '',
    'PR 创建后，工作流会在 PR 分支上依次执行：',
    '',
    `1. 覆盖层与结构校验：${OVERLAY_FILES.length} 个覆盖层文件与 \`master\` 逐字节一致、\`README.md\` 仅多语言切换行、受保护路径无变化、无覆盖层之外的分叉改动、PR 可干净合并。`,
    '2. `pnpm install --frozen-lockfile`',
    '3. `pnpm -C app install --frozen-lockfile`（`app/` 为独立 Expo 工作区，`vp check` 会一并检查）',
    '4. `pnpm build`（同时生成 `src/routeTree.gen.ts` 与 Worker 测试所需的构建产物）',
    '5. `pnpm build:docs`（生成 `docs/src/routeTree.gen.ts`，供 `vp check` 检查文档站）',
    '6. `pnpm types:check`（格式、类型感知 lint 与类型检查，覆盖 Web/Docs/Extension/App）',
    '7. `pnpm locales:check`',
    '8. `pnpm test --run`',
    '',
    '校验结果会以评论形式追加到本 PR。只有全部通过且满足自动合并条件时，工作流才会合并；否则 PR 保持打开，等待人工审查或修复。',
    '',
    '### 合并后的影响',
    '',
    '- 合并到 `master` 会触发 Cloudflare Workers Builds 按 `master` 构建并部署线上 Worker。',
    '- 部署命令包含 `pnpm db:migrate:remote`，会在部署前执行 D1 迁移；请留意 PR 中的上游迁移说明。',
    '',
    `<!-- sink-upstream-sync:${meta.targetRef} -->`,
    '',
  ].join('\n')
}

function commentTitle() {
  switch (meta.status) {
    case 'merged':
      return '✅ 上游同步已通过校验并自动合并'
    case 'ready':
      return '✅ 上游同步校验通过，等待人工审查合并'
    case 'validation_failed':
      return '❌ 上游同步校验失败，PR 保持打开'
    case 'merge_failed':
      return '⚠️ 校验通过，但自动合并失败'
    case 'prepare_failed':
      return '❌ 上游同步准备失败'
    case 'plan_failed':
      return '❌ 上游同步计划阶段失败'
    default:
      return '⚠️ 上游同步状态未知'
  }
}

function commentBody() {
  const lines = [`### ${commentTitle()}`, '']
  if (meta.status === 'merged') {
    lines.push(
      `PR #${meta.prNumber} 已合并到 \`master\`（head \`${short(meta.headSha)}\`）。Cloudflare Workers Builds 将按 \`master\` 触发部署，请到 Cloudflare 控制台确认本次构建与 D1 迁移结果。`,
    )
  } else if (meta.status === 'ready') {
    if (!meta.autoMergeRequested) {
      lines.push(
        '全部校验已通过。本次运行关闭了自动合并，因此 PR 保持打开；请审查后手动合并。合并到 `master` 会触发 Cloudflare Workers Builds 部署。',
      )
    } else {
      lines.push(
        '全部校验已通过，但本次变更不满足自动合并条件，PR 保持打开等待人工审查。审查通过后手动合并；合并到 `master` 会触发 Cloudflare Workers Builds 部署。',
      )
    }
  } else if (meta.status === 'validation_failed') {
    lines.push(
      'PR 校验未通过，工作流未合并该 PR。请打开本次运行日志查看失败阶段（覆盖层校验、依赖安装、类型检查、测试或构建）。',
    )
    if (meta.failedChecks) {
      lines.push(
        '',
        `失败的结构校验项：${meta.failedChecks
          .split(',')
          .map((item) => `\`${item}\``)
          .join('、')}`,
      )
    }
    lines.push(
      '',
      '修复上游兼容问题或更新 Fork 覆盖层后，可重新运行工作流；下一次运行会强制更新同一同步分支并重新执行完整校验。',
    )
  } else if (meta.status === 'merge_failed') {
    lines.push(
      '校验已通过，但自动合并失败。可能原因：PR 分支或基线在运行期间发生变化、PR 出现合并冲突、或仓库权限/保护规则阻止合并。请打开运行日志排查后在 PR 页面手动处理。',
    )
  } else if (meta.status === 'prepare_failed' || meta.status === 'plan_failed') {
    lines.push(
      '同步工作流在创建/更新 PR 之前失败，`master` 与线上部署未受影响。请打开本次运行日志查看原因（例如上游新增了与覆盖层同名的文件、上游目标在运行期间移动、或网络/API 错误）。',
    )
  } else {
    lines.push('本次运行未产生可识别的同步结果，请打开运行日志检查。')
  }
  lines.push('', summaryTable(), '', manualReasonsSection())
  if (meta.branch) lines.push(`- 同步分支：\`${meta.branch}\``)
  if (meta.headSha) lines.push(`- 分支提交：\`${short(meta.headSha)}\``)
  if (meta.runUrl) lines.push(`- 运行日志：${meta.runUrl}`)
  lines.push('', `<!-- sink-sync-report:${meta.headSha || 'none'}:${meta.status} -->`, '')
  return lines.join('\n')
}

function reasonText() {
  switch (meta.reason) {
    case 'already_on_target':
      return '`master` 已包含所选上游目标，无需同步'
    case 'content_matches_base':
      return '按上游目标生成的树与 `master` 完全一致，无需 PR'
    case 'upstream_update_available':
      return '检测到上游更新'
    default:
      return meta.reason || '—'
  }
}

function statusText() {
  switch (meta.status) {
    case 'merged':
      return '已自动合并'
    case 'ready':
      return '校验通过，等待人工合并'
    case 'validation_failed':
      return '校验失败，PR 保持打开'
    case 'merge_failed':
      return '自动合并失败'
    case 'prepare_failed':
      return '准备 PR 分支失败'
    case 'plan_failed':
      return '计划阶段失败'
    case 'noop':
      return '无需同步'
    default:
      return meta.status
  }
}

function renderSummary() {
  const lines = [
    '### Sink 上游同步结果',
    '',
    '| 字段 | 值 |',
    '| --- | --- |',
    `| 结果 | ${statusText()}（\`${meta.status}\`） |`,
    `| 判定 | ${reasonText()} |`,
    `| 上游仓库 | \`${UPSTREAM_REPOSITORY}\` |`,
    `| 上游目标 | \`${meta.targetRef || '—'}\` / \`${short(meta.targetCommit)}\` / ${version(meta.targetVersion)} |`,
    `| 当前 master | \`${short(meta.baseCommit)}\` / ${version(meta.baseVersion)} |`,
    `| 通道 | \`${meta.channel}\` |`,
    `| 版本变化 | ${meta.semverLabel || '—'}（\`${meta.semverType || 'unknown'}\`） |`,
    `| 变更规模 | ${meta.filesChanged} 个文件，+${meta.additions} / -${meta.deletions}（共 ${meta.linesChanged} 行） |`,
    `| 自动合并 | ${autoMergeText()} |`,
    `| 阶段结果 | plan=\`${meta.planResult || 'skipped'}\` prepare=\`${meta.prepareResult || 'skipped'}\` validate=\`${meta.validateResult || 'skipped'}\` merge=\`${meta.mergeResult || 'skipped'}\` |`,
  ]
  if (meta.prNumber) lines.push(`| PR | #${meta.prNumber} |`)
  if (meta.branch) lines.push(`| 分支 | \`${meta.branch}\` |`)
  if (meta.runUrl) lines.push(`| 运行日志 | ${meta.runUrl} |`)
  lines.push('', manualReasonsSection())
  if (meta.status === 'noop') {
    lines.push('本次运行未创建 PR，未修改 `master`，也未触发部署。', '')
  } else if (meta.status === 'merged') {
    lines.push(
      '同步 PR 已通过校验并合并到 `master`；Cloudflare Workers Builds 将按 `master` 触发部署。',
      '',
    )
  } else if (meta.status === 'ready') {
    lines.push('同步 PR 已通过校验，但未自动合并；请审查 PR 后手动合并。', '')
  } else if (meta.status === 'validation_failed') {
    lines.push('同步 PR 校验失败，PR 保持打开，未修改 `master`，线上部署不受影响。', '')
  } else {
    lines.push(
      '本次运行未完成同步；`master` 未被直接修改，线上部署不受影响（除非另有手动合并）。',
      '',
    )
  }
  return lines.join('\n')
}

function renderIssue() {
  return [
    'Sink 上游同步工作流运行失败，未能完成 PR 准备或校验。',
    '',
    `- 上游目标：\`${meta.targetRef || 'unknown'}\`（\`${short(meta.targetCommit)}\`）`,
    `- 通道：\`${meta.channel}\``,
    `- 状态：\`${meta.status}\``,
    meta.runUrl ? `- 运行日志：${meta.runUrl}` : '',
    '',
    '`master` 未被该工作流直接修改。请打开运行日志查看详情，解决问题后重新运行工作流。',
    '',
  ]
    .filter(Boolean)
    .join('\n')
}

let output = ''
switch (meta.kind) {
  case 'pr-body':
    output = renderPrBody()
    break
  case 'comment':
    output = commentBody()
    break
  case 'issue':
    output = renderIssue()
    break
  case 'summary':
  default:
    output = renderSummary()
    break
}

process.stdout.write(output)
