#!/usr/bin/env node
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  UPSTREAM_REPOSITORY,
  appendGithubOutput,
  appendStepSummary,
  classifyVersionChange,
  compareSemver,
  gitText,
  gitTrim,
  makeBranchName,
  manualReasonLabels,
  parseNumstat,
  parseSemver,
  readPackageVersion,
  resolveCommit,
  runGit,
  writeJson,
} from './lib.mjs'

const cwd = process.env.GITHUB_WORKSPACE || process.cwd()
const channel = (process.env.CHANNEL || 'stable').trim()
const targetRef = (process.env.TARGET_REF || '').trim()
const targetCommitInput = (process.env.TARGET_COMMIT || '').trim()
const autoMergeRequested = process.env.AUTO_MERGE_REQUESTED === 'true'

function readLimit(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got: ${raw}`)
  }
  return value
}

function short(commit) {
  return commit ? commit.slice(0, 12) : 'unknown'
}

function emit(plan) {
  const output = {
    update_required: plan.updateRequired,
    reason: plan.reason,
    channel: plan.channel,
    target_ref: plan.targetRef,
    target_commit: plan.targetCommit,
    target_version: plan.targetVersion,
    base_version: plan.baseVersion,
    base_commit: plan.baseCommit,
    semver_type: plan.semverType,
    semver_label: plan.semverLabel,
    merge_base: plan.mergeBase,
    upstream_commits: plan.upstreamCommits,
    files_changed: plan.stats.files,
    lines_changed: plan.stats.lines,
    additions: plan.stats.additions,
    deletions: plan.stats.deletions,
    manual_reasons: plan.manualReasons.join(','),
    auto_merge_requested: plan.autoMergeRequested,
    auto_merge_eligible: plan.autoMergeEligible,
    branch: plan.branch,
    pr_title: plan.prTitle,
    threshold_files: plan.thresholds.files,
    threshold_lines: plan.thresholds.lines,
  }

  appendGithubOutput(output)
  const planPath =
    process.env.PLAN_JSON || join(process.env.RUNNER_TEMP || tmpdir(), 'sink-sync-plan.json')
  writeJson(planPath, { ...output, manualReasonLabels: manualReasonLabels(plan.manualReasons) })

  const reasons = manualReasonLabels(plan.manualReasons)
  const lines = [
    '### Sink 上游同步计划',
    '',
    '| 字段 | 值 |',
    '| --- | --- |',
    `| 上游仓库 | \`${UPSTREAM_REPOSITORY}\` |`,
    `| 同步通道 | \`${plan.channel}\` |`,
    `| 上游目标 | \`${plan.targetRef}\` / \`${short(plan.targetCommit)}\` / v${plan.targetVersion || 'unknown'} |`,
    `| 当前 master | \`${short(plan.baseCommit)}\` / v${plan.baseVersion || 'unknown'} |`,
    `| 版本变化 | \`${plan.semverType}\`（${plan.semverLabel}） |`,
    `| 上游新增提交 | ${plan.upstreamCommits} |`,
    `| 变更规模 | ${plan.stats.files} 个文件，+${plan.stats.additions} / -${plan.stats.deletions}（共 ${plan.stats.lines} 行；阈值 ${plan.thresholds.files} 文件 / ${plan.thresholds.lines} 行） |`,
    `| 需要更新 | \`${plan.updateRequired}\`（${plan.reason}） |`,
    `| 自动合并资格 | \`${plan.autoMergeEligible}\` |`,
    `| 需人工审查原因 | ${reasons.length > 0 ? reasons.map((item) => `\`${item}\``).join('、') : '无'} |`,
  ]
  if (plan.branch) lines.push(`| PR 分支 | \`${plan.branch}\` |`)
  lines.push('')
  if (!plan.updateRequired) {
    lines.push('当前 `master` 已包含所选上游目标，本次运行不会创建分支或 PR。')
    lines.push('')
  } else if (plan.autoMergeEligible) {
    lines.push(
      '本次同步将创建/更新 PR，只有全部校验通过后才会自动合并；合并后 Cloudflare Workers Builds 会按 `master` 触发部署。',
    )
    lines.push('')
  } else if (plan.autoMergeRequested) {
    lines.push('本次同步将创建/更新 PR 并执行完整校验，但不会自动合并，需要人工审查后合并。')
    lines.push('')
  } else {
    lines.push('本次运行已关闭自动合并：将创建/更新 PR 并执行完整校验，等待人工合并。')
    lines.push('')
  }
  const markdown = lines.join('\n')
  appendStepSummary(markdown)
  process.stdout.write(`${markdown}\n`)
}

function main() {
  if (!['stable', 'edge'].includes(channel)) {
    throw new Error(`Unsupported channel: ${channel}`)
  }
  if (!targetRef) throw new Error('TARGET_REF is required')
  if (!targetCommitInput) throw new Error('TARGET_COMMIT is required')

  const baseCommit = resolveCommit(cwd, 'HEAD')
  const targetCommit = resolveCommit(cwd, targetCommitInput)
  if (!baseCommit) throw new Error('Could not resolve HEAD for the fork base commit')
  if (!targetCommit) throw new Error(`Could not resolve target commit ${targetCommitInput}`)
  if (targetCommit !== targetCommitInput.toLowerCase()) {
    throw new Error(
      `Target commit mismatch: expected ${targetCommitInput}, resolved ${targetCommit}`,
    )
  }

  const thresholds = {
    files: readLimit('MAX_FILES', 80),
    lines: readLimit('MAX_LINES', 3000),
  }
  const baseVersion = readPackageVersion(cwd, baseCommit)
  const targetVersion = readPackageVersion(cwd, targetCommit)
  const targetIsAncestor =
    runGit(['merge-base', '--is-ancestor', targetCommit, baseCommit], {
      cwd,
      allowFailure: true,
    }).status === 0

  if (targetIsAncestor) {
    emit({
      updateRequired: false,
      reason: 'already_on_target',
      channel,
      targetRef,
      targetCommit,
      targetVersion,
      baseVersion,
      baseCommit,
      semverType: 'none',
      semverLabel: '已包含上游目标',
      mergeBase: targetCommit,
      upstreamCommits: 0,
      stats: { files: 0, additions: 0, deletions: 0, lines: 0 },
      manualReasons: [],
      autoMergeRequested,
      autoMergeEligible: false,
      branch: '',
      prTitle: '',
      thresholds,
    })
    return
  }

  const mergeBase = gitTrim(cwd, ['merge-base', baseCommit, targetCommit], {
    allowFailure: true,
  })
  const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
  const diffBase = mergeBase || emptyTree
  const stats = parseNumstat(
    gitText(cwd, ['diff', '--numstat', diffBase, targetCommit], { allowFailure: true }) || '',
  )
  const upstreamCommits = Number.parseInt(
    gitTrim(cwd, ['rev-list', '--count', `${diffBase}..${targetCommit}`], {
      allowFailure: true,
    }) || '0',
    10,
  )

  const semver = classifyVersionChange(baseVersion, targetVersion)
  const manualReasons = []
  const addReason = (reason) => {
    if (reason && !manualReasons.includes(reason)) manualReasons.push(reason)
  }

  if (channel !== 'stable') addReason('edge_channel')
  addReason(semver.autoMergeReason)
  if (!mergeBase) addReason('unrelated_history')

  if (channel === 'stable') {
    const tagVersion = parseSemver(targetRef)
    const packageVersion = parseSemver(targetVersion)
    if (!tagVersion) {
      addReason('non_semver_tag')
    } else if (packageVersion && compareSemver(tagVersion, packageVersion) !== 0) {
      addReason('tag_version_mismatch')
    }
  }

  if (stats.files > thresholds.files || stats.lines > thresholds.lines) {
    addReason('change_size_exceeds_threshold')
  }

  const autoMergeEligible = channel === 'stable' && autoMergeRequested && manualReasons.length === 0
  const branch = makeBranchName(channel, targetRef, targetCommit)
  const prTitle =
    channel === 'edge'
      ? `chore(sync): preview upstream edge ${short(targetCommit)}`
      : `chore(sync): sync upstream ${targetRef}`

  emit({
    updateRequired: true,
    reason: 'upstream_update_available',
    channel,
    targetRef,
    targetCommit,
    targetVersion,
    baseVersion,
    baseCommit,
    semverType: semver.type,
    semverLabel: semver.label,
    mergeBase: mergeBase || '',
    upstreamCommits: Number.isFinite(upstreamCommits) ? upstreamCommits : 0,
    stats,
    manualReasons,
    autoMergeRequested,
    autoMergeEligible,
    branch,
    prTitle,
    thresholds,
  })
}

try {
  main()
} catch (error) {
  console.error(`[plan] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
