import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const UPSTREAM_REPOSITORY = 'miantiao-me/Sink'
export const BASE_BRANCH = 'master'
export const PR_BRANCH_PREFIX = 'sync/upstream-'

// Fork-owned files that must survive every upstream synchronization unchanged.
// Keep this list in sync with the files documented in the workflow/README.
export const OVERLAY_FILES = [
  'README.zh-CN.md',
  'AGENTS.zh-CN.md',
  'CODE_OF_CONDUCT.zh-CN.md',
  'skills/sink/SKILL.zh-CN.md',
  'server/middleware/0.openapi-i18n.ts',
  'server/i18n/openapi.zh-CN.json',
  'tests/openapi-i18n.spec.ts',
]

// Fork-owned paths that are restored from master on every sync so the updater
// itself (and GITHUB_TOKEN's workflow-file push restriction) never drift.
export const PROTECTED_PATHS = ['.github/workflows', 'scripts/upstream-sync']

export const README_LANGUAGE_LINE = '**English** | [简体中文](./README.zh-CN.md)'
export const README_LANGUAGE_LINK_PATTERN = /\[简体中文\]\(\.?\/?README\.zh-CN\.md\)/

export const MANUAL_REASON_LABELS = {
  auto_merge_disabled: '本次运行关闭了自动合并',
  change_size_exceeds_threshold: '变更规模超过自动合并阈值',
  edge_channel: 'edge 通道（仅用于预览，不自动合并）',
  invalid_version: '版本号无法解析',
  major_version: '主版本升级（major）',
  non_increasing_version: '目标版本未高于当前版本',
  non_semver_tag: 'Release 标签不是语义化版本',
  pre_1_0_minor_version: '0.x 次版本升级（可能包含破坏性变更）',
  prerelease_version: '预发布版本',
  tag_version_mismatch: 'Release 标签与 package.json 版本不一致',
  unrelated_history: '与上游没有共同提交历史',
}

export function resolveCommit(cwd, revision) {
  const result = runGit(['rev-parse', '--verify', `${revision}^{commit}`], {
    cwd,
    allowFailure: true,
  })
  if (result.status !== 0 || !result.stdout.trim()) return null
  return result.stdout.trim()
}

export function runGit(args, { cwd = process.cwd(), allowFailure = false } = {}) {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 100 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { status: 0, stdout, stderr: '' }
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 1
    const stdout = String(error.stdout || '')
    const stderr = String(error.stderr || '')
    if (allowFailure) return { status, stdout, stderr }

    const details = [stdout, stderr]
      .map((value) => value.trim())
      .filter(Boolean)
      .join('\n')
    throw new Error(
      `git ${args.join(' ')} failed (exit ${status})${details ? `:\n${details}` : ''}`,
    )
  }
}

export function gitText(cwd, args, options = {}) {
  const result = runGit(args, { cwd, ...options })
  if (result.status !== 0) return null
  return result.stdout
}

export function gitTrim(cwd, args, options = {}) {
  const result = runGit(args, { cwd, ...options })
  if (result.status !== 0) return null
  return result.stdout.trim()
}

export function gitShow(cwd, revision, path) {
  const result = runGit(['show', `${revision}:${path}`], { cwd, allowFailure: true })
  return result.status === 0 ? result.stdout : null
}

export function gitObjectExists(cwd, revision, path) {
  return runGit(['cat-file', '-e', `${revision}:${path}`], { cwd, allowFailure: true }).status === 0
}

export function gitDiffQuiet(cwd, left, right, paths = []) {
  const args = ['diff', '--quiet', left, right]
  if (paths.length > 0) args.push('--', ...paths)
  const result = runGit(args, { cwd, allowFailure: true })
  if (result.status === 0) return true
  if (result.status === 1) return false
  throw new Error(
    `git diff --quiet ${left} ${right} failed (exit ${result.status}): ${result.stderr.trim()}`,
  )
}

export function readPackageVersion(cwd, revision) {
  const raw = gitShow(cwd, revision, 'package.json')
  if (!raw) return ''
  try {
    const parsed = JSON.parse(raw)
    return typeof parsed.version === 'string' ? parsed.version.trim() : ''
  } catch {
    return ''
  }
}

export function parseSemver(input) {
  const value = String(input ?? '').trim()
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(value)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || '',
    build: match[5] || '',
  }
}

function comparePrerelease(left, right) {
  if (!left && !right) return 0
  if (!left) return 1
  if (!right) return -1

  const leftParts = left.split('.')
  const rightParts = right.split('.')
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const a = leftParts[index]
    const b = rightParts[index]
    if (a === undefined) return -1
    if (b === undefined) return 1
    const aNumeric = /^\d+$/.test(a)
    const bNumeric = /^\d+$/.test(b)
    if (aNumeric && bNumeric) {
      const difference = Number(a) - Number(b)
      if (difference !== 0) return difference > 0 ? 1 : -1
    } else if (aNumeric) {
      return -1
    } else if (bNumeric) {
      return 1
    } else if (a !== b) {
      return a > b ? 1 : -1
    }
  }
  return 0
}

export function compareSemver(left, right) {
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1
  }
  return comparePrerelease(left.prerelease, right.prerelease)
}

/**
 * Classifies a target version against the current fork version.
 * Auto-merge is intentionally conservative:
 * - 0.x minor bumps are manual because the project used minor bumps for the
 *   breaking v0.4.0 rewrite (see docs/content/docs/deployment/upgrading).
 * - major, prerelease, downgrade, equal and unparsable versions are manual.
 */
export function classifyVersionChange(currentVersion, targetVersion) {
  const current = parseSemver(currentVersion)
  const target = parseSemver(targetVersion)

  if (!current || !target) {
    return {
      type: 'unknown',
      label: '版本号无法解析',
      autoMergeReason: 'invalid_version',
    }
  }

  const comparison = compareSemver(target, current)
  if (comparison === 0) {
    return {
      type: 'none',
      label: '版本未变化',
      autoMergeReason: 'non_increasing_version',
    }
  }
  if (comparison < 0) {
    return {
      type: 'downgrade',
      label: '版本回退',
      autoMergeReason: 'non_increasing_version',
    }
  }
  if (current.prerelease || target.prerelease) {
    return {
      type: 'prerelease',
      label: '预发布版本',
      autoMergeReason: 'prerelease_version',
    }
  }
  if (target.major !== current.major) {
    return {
      type: 'major',
      label: '主版本升级（major）',
      autoMergeReason: 'major_version',
    }
  }
  if (target.minor !== current.minor) {
    if (target.major === 0) {
      return {
        type: 'minor',
        label: '0.x 次版本升级（minor）',
        autoMergeReason: 'pre_1_0_minor_version',
      }
    }
    return {
      type: 'minor',
      label: '次版本升级（minor）',
      autoMergeReason: '',
    }
  }
  return {
    type: 'patch',
    label: '修订版本升级（patch）',
    autoMergeReason: '',
  }
}

/**
 * Applies the fork's one-line language switch to the upstream README.
 * The result is deterministic so validation can assert that README.md equals
 * upstream README + this overlay and nothing else.
 */
export function applyReadmeOverlay(targetReadme) {
  if (typeof targetReadme !== 'string' || targetReadme.length === 0) {
    throw new Error('Upstream README.md is empty or missing')
  }
  if (README_LANGUAGE_LINK_PATTERN.test(targetReadme)) {
    throw new Error(
      'Upstream README.md already links to README.zh-CN.md; refusing to add a duplicate language switch',
    )
  }

  const eol = targetReadme.includes('\r\n') ? '\r\n' : '\n'
  const lines = targetReadme.replace(/\r\n/g, '\n').split('\n')
  const headingIndex = lines.findIndex((line) => /^#\s+\S/.test(line))
  if (headingIndex === -1) {
    throw new Error('Upstream README.md has no level-1 heading to anchor the language switch')
  }

  const before = lines.slice(0, headingIndex + 1)
  const after = lines.slice(headingIndex + 1)
  while (after.length > 0 && after[0].trim() === '') after.shift()

  return [...before, '', README_LANGUAGE_LINE, '', ...after].join(eol)
}

export function parseNumstat(output) {
  let files = 0
  let additions = 0
  let deletions = 0
  for (const line of String(output || '').split('\n')) {
    if (!line.trim()) continue
    const parts = line.split('\t')
    if (parts.length < 3) continue
    files += 1
    const added = Number.parseInt(parts[0], 10)
    const deleted = Number.parseInt(parts[1], 10)
    if (Number.isFinite(added)) additions += added
    if (Number.isFinite(deleted)) deletions += deleted
  }
  return { files, additions, deletions, lines: additions + deletions }
}

export function sanitizeBranchPart(value) {
  const sanitized = String(value || '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return sanitized || 'unknown'
}

export function makeBranchName(channel, targetRef, targetCommit) {
  if (channel === 'edge') {
    return `${PR_BRANCH_PREFIX}edge-${String(targetCommit).slice(0, 8)}`
  }
  return `${PR_BRANCH_PREFIX}${sanitizeBranchPart(targetRef)}`
}

export function isAllowedOverlayDiffPath(path) {
  if (path === 'README.md') return true
  if (OVERLAY_FILES.includes(path)) return true
  if (path.startsWith('.github/workflows/')) return true
  if (path.startsWith('scripts/upstream-sync/')) return true
  return false
}

export function manualReasonLabels(reasons) {
  return reasons.map((reason) => MANUAL_REASON_LABELS[reason] || reason)
}

export function ensureDirectoryFor(filePath) {
  mkdirSync(dirname(filePath), { recursive: true })
}

export function writeFile(filePath, content) {
  ensureDirectoryFor(filePath)
  writeFileSync(filePath, content, 'utf8')
}

export function appendGithubOutput(values) {
  const outputPath = process.env.GITHUB_OUTPUT
  if (!outputPath) return
  const lines = []
  for (const [key, value] of Object.entries(values)) {
    const text = value === undefined || value === null ? '' : String(value)
    if (text.includes('\n')) {
      const delimiter = `EOF_${Math.random().toString(36).slice(2)}`
      lines.push(`${key}<<${delimiter}`, text, delimiter)
    } else {
      lines.push(`${key}=${text}`)
    }
  }
  appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8')
}

export function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (!summaryPath) return
  writeFileSync(summaryPath, markdown.endsWith('\n') ? markdown : `${markdown}\n`, {
    encoding: 'utf8',
    flag: 'a',
  })
}

export function writeJson(filePath, value) {
  writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

export function scriptDirectory() {
  return dirname(fileURLToPath(import.meta.url))
}

export function pathExists(path) {
  return existsSync(resolve(path))
}
