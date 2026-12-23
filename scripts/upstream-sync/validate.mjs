#!/usr/bin/env node
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  OVERLAY_FILES,
  PROTECTED_PATHS,
  appendGithubOutput,
  appendStepSummary,
  applyReadmeOverlay,
  gitObjectExists,
  gitShow,
  gitText,
  gitTrim,
  isAllowedOverlayDiffPath,
  parseNumstat,
  readPackageVersion,
  resolveCommit,
  runGit,
  writeJson,
  writeFile,
} from './lib.mjs'

const cwd = process.env.GITHUB_WORKSPACE || process.cwd()
const baseInput = (process.env.BASE_COMMIT || '').trim()
const targetInput = (process.env.TARGET_COMMIT || '').trim()
const targetRef = (process.env.TARGET_REF || '').trim()
const targetVersion = (process.env.TARGET_VERSION || '').trim()
const baseVersion = (process.env.BASE_VERSION || '').trim()
const channel = (process.env.CHANNEL || 'stable').trim()
const semverType = (process.env.SEMVER_TYPE || '').trim()
const autoMergeEligible = process.env.AUTO_MERGE_ELIGIBLE === 'true'
const manualReasons = (process.env.MANUAL_REASONS || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)
const expectedHead = (process.env.HEAD_SHA || '').trim()

function short(commit) {
  return commit ? commit.slice(0, 12) : 'unknown'
}

function main() {
  const baseCommit = resolveCommit(cwd, baseInput)
  const targetCommit = resolveCommit(cwd, targetInput)
  const headCommit = gitTrim(cwd, ['rev-parse', 'HEAD'])
  if (!baseCommit) throw new Error(`Could not resolve base commit: ${baseInput}`)
  if (!targetCommit) throw new Error(`Could not resolve target commit: ${targetInput}`)
  if (!headCommit) throw new Error('Could not resolve HEAD')

  const checks = []
  const addCheck = (name, fn) => {
    try {
      const detail = fn()
      checks.push({ name, ok: true, detail: typeof detail === 'string' ? detail : 'ok' })
    } catch (error) {
      checks.push({
        name,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  addCheck('commit-metadata', () => {
    if (expectedHead && headCommit !== expectedHead) {
      throw new Error(`HEAD changed: expected ${short(expectedHead)}, got ${short(headCommit)}`)
    }
    const message = gitText(cwd, ['log', '-1', '--format=%B', 'HEAD']) || ''
    if (!message.includes(`Sink-Upstream-Commit: ${targetCommit}`)) {
      throw new Error('Prepared commit is missing the Sink-Upstream-Commit trailer')
    }
    if (!message.includes(`Sink-Upstream-Release: ${targetRef}`)) {
      throw new Error('Prepared commit is missing the Sink-Upstream-Release trailer')
    }
    const parents = (gitTrim(cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']) || '')
      .split(/\s+/)
      .slice(1)
    if (parents[0] !== baseCommit || parents[1] !== targetCommit) {
      throw new Error(
        `Unexpected parents: ${parents.map(short).join(', ')}; expected ${short(baseCommit)} + ${short(targetCommit)}`,
      )
    }
    return `parents ${short(baseCommit)} + ${short(targetCommit)}`
  })

  for (const path of OVERLAY_FILES) {
    addCheck(`overlay:${path}`, () => {
      if (gitObjectExists(cwd, targetCommit, path)) {
        throw new Error(`Upstream target now ships ${path}; manual decision required`)
      }
      if (!gitObjectExists(cwd, headCommit, path)) {
        throw new Error(`Missing from prepared branch`)
      }
      const diff = runGit(['diff', '--quiet', baseCommit, headCommit, '--', path], {
        cwd,
        allowFailure: true,
      })
      if (diff.status !== 0) {
        throw new Error('Content differs from master overlay')
      }
      return 'identical to master'
    })
  }

  addCheck('protected-paths', () => {
    const diff = runGit(['diff', '--quiet', baseCommit, headCommit, '--', ...PROTECTED_PATHS], {
      cwd,
      allowFailure: true,
    })
    if (diff.status !== 0) {
      throw new Error(
        `Prepared branch changes fork-owned protected paths: ${PROTECTED_PATHS.join(', ')}`,
      )
    }
    return PROTECTED_PATHS.join(', ')
  })

  addCheck('readme-overlay', () => {
    const targetReadme = gitShow(cwd, targetCommit, 'README.md')
    if (targetReadme === null) throw new Error('Upstream target has no README.md')
    const expected = applyReadmeOverlay(targetReadme)
    const actual = gitShow(cwd, headCommit, 'README.md')
    if (actual === null) throw new Error('Prepared branch has no README.md')
    if (actual !== expected) {
      throw new Error('README.md is not exactly upstream README + the language-switch line')
    }
    return 'upstream README + language line'
  })

  addCheck('allowed-diff', () => {
    const changed = (
      gitText(cwd, ['diff', '--name-only', '--no-renames', targetCommit, headCommit]) || ''
    )
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const unexpected = changed.filter((path) => !isAllowedOverlayDiffPath(path))
    if (unexpected.length > 0) {
      throw new Error(
        `Unexpected fork changes outside the allowed overlay: ${unexpected.join(', ')}`,
      )
    }
    return `${changed.length} allowed overlay/protected path(s)`
  })

  addCheck('package-version', () => {
    const headVersion = readPackageVersion(cwd, headCommit)
    if (!headVersion) throw new Error('Prepared branch has no readable package.json version')
    if (headVersion !== targetVersion) {
      throw new Error(`package.json version ${headVersion} does not match target ${targetVersion}`)
    }
    const headPackage = gitShow(cwd, headCommit, 'package.json')
    const targetPackage = gitShow(cwd, targetCommit, 'package.json')
    if (headPackage !== targetPackage) {
      throw new Error('package.json differs from the upstream target')
    }
    return `v${headVersion}`
  })

  addCheck('base-ancestry', () => {
    const result = runGit(['merge-base', '--is-ancestor', baseCommit, headCommit], {
      cwd,
      allowFailure: true,
    })
    if (result.status !== 0) throw new Error('Prepared commit does not descend from master')
    const mergeBase = gitTrim(cwd, ['merge-base', baseCommit, headCommit])
    if (mergeBase !== baseCommit) {
      throw new Error(`Unexpected merge-base ${short(mergeBase)}; expected ${short(baseCommit)}`)
    }
    return `base ${short(baseCommit)} is first parent`
  })

  addCheck('merge-tree', () => {
    const result = runGit(['merge-tree', '--write-tree', baseCommit, headCommit], {
      cwd,
      allowFailure: true,
    })
    if (result.status !== 0) {
      const details = [result.stdout, result.stderr]
        .map((value) => value.trim())
        .filter(Boolean)
        .join('\n')
      throw new Error(`Simulated PR merge has conflicts${details ? `:\n${details}` : ''}`)
    }
    return 'clean merge into master'
  })

  const stats = parseNumstat(gitText(cwd, ['diff', '--numstat', baseCommit, headCommit]) || '')
  const failed = checks.filter((check) => !check.ok)
  const ok = failed.length === 0

  const report = {
    ok,
    headCommit,
    baseCommit,
    targetCommit,
    targetRef,
    targetVersion,
    baseVersion,
    channel,
    semverType,
    autoMergeEligible,
    manualReasons,
    stats,
    checks,
  }
  const reportDir = process.env.RUNNER_TEMP || tmpdir()
  writeJson(join(reportDir, 'sink-sync-validation.json'), report)

  const lines = [
    '### Sink 上游同步覆盖层与结构校验',
    '',
    `- 结果：${ok ? '✅ 通过' : '❌ 失败'}`,
    `- 目标：\`${targetRef}\`（\`${short(targetCommit)}\`，v${targetVersion || 'unknown'}）`,
    `- 分支提交：\`${short(headCommit)}\`；基线：\`${short(baseCommit)}\`（v${baseVersion || 'unknown'}）`,
    `- PR 变更规模：${stats.files} 个文件，+${stats.additions} / -${stats.deletions}（共 ${stats.lines} 行）`,
    '',
    '| 检查项 | 结果 | 详情 |',
    '| --- | --- | --- |',
    ...checks.map(
      (check) =>
        `| \`${check.name}\` | ${check.ok ? '✅' : '❌'} | ${String(check.detail).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`,
    ),
    '',
  ]
  const markdown = lines.join('\n')
  writeFile(join(reportDir, 'sink-sync-validation.md'), markdown)
  appendStepSummary(markdown)
  process.stdout.write(`${markdown}\n`)

  appendGithubOutput({
    integrity_ok: ok,
    failed_checks: failed.map((check) => check.name).join(','),
    files_changed: stats.files,
    lines_changed: stats.lines,
    additions: stats.additions,
    deletions: stats.deletions,
  })

  if (!ok) {
    process.exitCode = 1
  }
}

try {
  main()
} catch (error) {
  console.error(`[validate] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
