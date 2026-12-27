import { execFileSync } from 'node:child_process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

/**
 * The commit being built, in short form, for the builds of the app and the
 * server function. Ends with a plus when files have been changed since. A
 * pull request is built from a temporary merge, so there the workflow says
 * which commit it is in COMMIT_SHA.
 */
export function commit() {
  if (process.env.COMMIT_SHA) return process.env.COMMIT_SHA.slice(0, 7)
  try {
    const changed = git('status', '--porcelain', '--untracked-files=no') !== ''
    return git('rev-parse', 'HEAD').slice(0, 7) + (changed ? '+' : '')
  } catch {
    // Not built from a git checkout.
    return 'unknown'
  }
}
