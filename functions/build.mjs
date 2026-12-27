// Bundles the function, with the game rules it shares with the app and the commit it is built from.
import { build, context } from 'esbuild'
import { commit } from '../scripts/commit.mjs'

const options = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'lib/index.js',
  external: ['firebase-admin', 'firebase-functions'],
  define: { __COMMIT__: JSON.stringify(commit()) },
  logLevel: 'info',
}

if (process.argv.includes('--watch')) await (await context(options)).watch()
else await build(options)
