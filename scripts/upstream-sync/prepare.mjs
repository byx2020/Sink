#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  BASE_BRANCH,
  OVERLAY_FILES,
  PR_BRANCH_PREFIX,
  PROTECTED_PATHS,
  appendGithubOutput,
  appendStepSummary,
  applyReadmeOverlay,
  gitDiffQuiet,
  gitObjectExists,
  gitShow,
  gitText,
  gitTrim,
  parseNumstat,
  resolveCommit,
  runGit,
  writeJson,
} from './lib.mjs'

const cwd = process.env.GITHUB_WORKSPACE || process.cwd()
const baseInput = (process.env.BASE_COMMIT || '').trim()
const targetInput = (process.env.TARGET_COMMIT || '').trim()
const targetRef = (process.env.TARGET_REF || '').trim()
const targetVersion = (process.env.TARGET_VERSION || '').trim()
const baseVersion = (process.env.BASE_VERSION || '').trim()
const channel = (process.env.CHANNEL || 'stable').trim()
const branch = (process.env.BRANCH || '').trim()
const semverType = (process.env.SEMVER_TYPE || '').trim()

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

function short(commit) {
  return commit ? commit.slice(0, 12) : 'unknown'
}

function assertBranchName() {
  if (!branch.startsWith(PR_BRANCH_PREFIX)) {
    throw new Error(`Refusing to prepare unexpected branch name: ${branch || '(empty)'}`)
  }
  if (branch === BASE_BRANCH || branch === `origin/${BASE_BRANCH}`) {
    throw new Error('Refusing to prepare the protected base branch')
  }
  if (branch.includes('..') || branch.endsWith('/') || branch.endsWith('.lock')) {
    throw new Error(`Invalid sync branch name: ${branch}`)
  }
  const check = runGit(['check-ref-format', '--branch', branch], { cwd, allowFailure: true })
  if (check.status !== 0) throw new Error(`git rejected sync branch name: ${branch}`)
}

function restoreBasePath(relativePath, baseCommit) {
  runGit(['rm', '-r', '-f', '--ignore-unmatch', '--', relativePath], { cwd, allowFailure: true })
  if (gitObjectExists(cwd, baseCommit, relativePath)) {
    runGit(['checkout', baseCommit, '--', relativePath], { cwd })
  }
  const result = runGit(['diff', '--cached', '--quiet', baseCommit, '--', relativePath], {
    cwd,
    allowFailure: true,
  })
  if (result.status !== 0) {
    throw new Error(`Failed to restore fork-owned path from master: ${relativePath}`)
  }
}

function emitNoChange(reason, targetCommit) {
  const output = {
    changed: 'false',
    reason,
    head_sha: '',
    files_changed: '0',
    lines_changed: '0',
    additions: '0',
    deletions: '0',
    upstream_commits: '0',
    commit_subject: '',
  }
  appendGithubOutput(output)
  const markdown = [
    '### Sink 上游同步准备结果',
    '',
    `- 目标：\`${targetRef}\`（\`${short(targetCommit)}\`）`,
    `- 结果：未生成 PR（\`${reason}\`）`,
    '',
  ].join('\n')
  appendStepSummary(markdown)
  process.stdout.write(markdown)
}

function main() {
  assertBranchName()
  const baseCommit = resolveCommit(cwd, baseInput)
  const targetCommit = resolveCommit(cwd, targetInput)
  if (!baseCommit) throw new Error(`Could not resolve base commit: ${baseInput}`)
  if (!targetCommit) throw new Error(`Could not resolve target commit: ${targetInput}`)

  const headCommit = gitTrim(cwd, ['rev-parse', 'HEAD'])
  if (headCommit !== baseCommit) {
    throw new Error(
      `master moved during this run (planned ${short(baseCommit)}, checked out ${short(headCommit)}); re-run the workflow`,
    )
  }
  const trackedStatus = gitTrim(cwd, ['status', '--porcelain=v1', '--untracked-files=no'])
  if (trackedStatus) {
    throw new Error(`Upstream sync requires a clean tracked worktree:\n${trackedStatus}`)
  }

  // Never overwrite files that upstream has started to ship itself. If upstream
  // adds an official Chinese README (or the sync script path), a human should
  // decide whether to keep the fork overlay or switch to the official file.
  const collisions = []
  for (const path of [...OVERLAY_FILES, 'scripts/upstream-sync']) {
    if (gitObjectExists(cwd, targetCommit, path)) collisions.push(path)
  }
  if (collisions.length > 0) {
    throw new Error(
      `Upstream target ${targetRef} already contains fork-owned path(s): ${collisions.join(', ')}. ` +
        'Refusing to overwrite them automatically; manual migration is required.',
    )
  }

  const targetReadme = gitShow(cwd, targetCommit, 'README.md')
  if (targetReadme === null) {
    throw new Error(`Upstream target ${targetRef} has no README.md`)
  }
  const readmeWithOverlay = applyReadmeOverlay(targetReadme)

  // Build the desired tree in the index/worktree: start from the upstream
  // target, then re-apply the fork-owned protected layer and Chinese overlay.
  runGit(['checkout', '-B', branch, baseCommit], { cwd })
  runGit(['read-tree', '--reset', '-u', targetCommit], { cwd })

  for (const protectedPath of PROTECTED_PATHS) {
    restoreBasePath(protectedPath, baseCommit)
  }

  runGit(['checkout', baseCommit, '--', ...OVERLAY_FILES], { cwd })
  runGit(['add', '-f', '--', ...OVERLAY_FILES], { cwd })
  const overlayMatchesBase = runGit(
    ['diff', '--cached', '--quiet', baseCommit, '--', ...OVERLAY_FILES],
    { cwd, allowFailure: true },
  )
  if (overlayMatchesBase.status !== 0) {
    throw new Error('Fork overlay files were not restored from master')
  }

  writeFileSync(join(cwd, 'README.md'), readmeWithOverlay, 'utf8')
  runGit(['add', '--', 'README.md'], { cwd })
  runGit(['add', '-A'], { cwd })

  const indexMatchesBase = runGit(['diff', '--cached', '--quiet', baseCommit], {
    cwd,
    allowFailure: true,
  })
  if (indexMatchesBase.status === 0) {
    runGit(['reset', '--hard', baseCommit], { cwd })
    emitNoChange('content_matches_base', targetCommit)
    return
  }
  if (indexMatchesBase.status !== 1) {
    throw new Error(
      `Could not compare prepared tree with master (git diff exit ${indexMatchesBase.status})`,
    )
  }

  const tree = gitTrim(cwd, ['write-tree'])
  const subject = `chore(sync): sync upstream Sink ${targetRef}`
  const trailers = [
    `Sink-Upstream-Release: ${targetRef}`,
    `Sink-Upstream-Commit: ${targetCommit}`,
    `Sink-Upstream-Channel: ${channel}`,
  ].join('\n')
  const commit = gitTrim(cwd, [
    'commit-tree',
    tree,
    '-p',
    baseCommit,
    '-p',
    targetCommit,
    '-m',
    subject,
    '-m',
    trailers,
  ])
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`git commit-tree returned an unexpected object id: ${commit}`)
  }
  runGit(['reset', '--hard', commit], { cwd })

  const parentLine = gitTrim(cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']) || ''
  const parents = parentLine.split(/\s+/).slice(1)
  if (parents[0] !== baseCommit || parents[1] !== targetCommit) {
    throw new Error(
      `Prepared commit has unexpected parents: ${parents.map(short).join(', ')}; expected ${short(baseCommit)}, ${short(targetCommit)}`,
    )
  }

  if (!gitDiffQuiet(cwd, baseCommit, 'HEAD', PROTECTED_PATHS)) {
    throw new Error('Prepared commit changes fork-owned protected paths')
  }
  if (!gitDiffQuiet(cwd, baseCommit, 'HEAD', OVERLAY_FILES)) {
    throw new Error('Prepared commit changes fork-owned Chinese overlay files')
  }

  const stats = parseNumstat(gitText(cwd, ['diff', '--numstat', baseCommit, 'HEAD']) || '')
  const mergeBase = gitTrim(cwd, ['merge-base', baseCommit, targetCommit], { allowFailure: true })
  const upstreamCommits = mergeBase
    ? Number.parseInt(
        gitTrim(cwd, ['rev-list', '--count', `${mergeBase}..${targetCommit}`], {
          allowFailure: true,
        }) || '0',
        10,
      )
    : 0

  let pushed = false
  let pushError = ''
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const result = runGit(['push', '--force', 'origin', `HEAD:refs/heads/${branch}`], {
      cwd,
      allowFailure: true,
    })
    if (result.status === 0) {
      pushed = true
      break
    }
    pushError = [result.stdout, result.stderr]
      .map((value) => value.trim())
      .filter(Boolean)
      .join('\n')
    if (attempt < 3) sleep(2000)
  }
  if (!pushed) {
    throw new Error(`Could not push sync branch ${branch} to origin:\n${pushError}`)
  }

  const output = {
    changed: 'true',
    reason: 'prepared',
    head_sha: commit,
    files_changed: String(stats.files),
    lines_changed: String(stats.lines),
    additions: String(stats.additions),
    deletions: String(stats.deletions),
    upstream_commits: String(Number.isFinite(upstreamCommits) ? upstreamCommits : 0),
    commit_subject: subject,
  }
  appendGithubOutput(output)
  const metaPath = join(process.env.RUNNER_TEMP || tmpdir(), 'sink-sync-prepare.json')
  writeJson(metaPath, {
    ...output,
    branch,
    baseCommit,
    targetCommit,
    targetRef,
    targetVersion,
    baseVersion,
    channel,
    semverType,
  })

  const markdown = [
    '### Sink 上游同步分支已准备',
    '',
    '| 字段 | 值 |',
    '| --- | --- |',
    `| 上游目标 | \`${targetRef}\`（\`${short(targetCommit)}\`） |`,
    `| 分支 | \`${branch}\` |`,
    `| 提交 | \`${short(commit)}\`（父提交 \`${short(baseCommit)}\` + 上游 \`${short(targetCommit)}\`） |`,
    `| 变更规模 | ${stats.files} 个文件，+${stats.additions} / -${stats.deletions}（共 ${stats.lines} 行） |`,
    `| 上游新增提交 | ${Number.isFinite(upstreamCommits) ? upstreamCommits : 0} |`,
    '',
    '该分支只包含上游变更与 Fork 自有覆盖层；`master` 未被直接修改，后续必须经过 PR 校验流程。',
    '',
  ].join('\n')
  appendStepSummary(markdown)
  process.stdout.write(`${markdown}\n`)
}

try {
  main()
} catch (error) {
  console.error(`[prepare] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
