/**
 * Wrangler's bundler gives node:stream and iconv-lite's ./streams.js the same
 * helper name, so `require("./streams")(iconv)` calls the stream module.
 * Point that require at a differently named file before deploy.
 */
import fs from 'node:fs'
import path from 'node:path'

const libDir = path.resolve('node_modules/iconv-lite/lib')
const source = path.join(libDir, 'streams.js')
const target = path.join(libDir, 'stream-support.js')
const indexPath = path.join(libDir, 'index.js')

if (!fs.existsSync(source)) {
  console.log('iconv-lite streams.js not found; skipping patch')
  process.exit(0)
}

let index = fs.readFileSync(indexPath, 'utf8')
const guarded = 'if (false && nodeVer) {'
if (!index.includes(guarded)) {
  if (!index.includes('if (nodeVer) {')) throw new Error('Could not find iconv-lite node extension block')
  index = index.replace('if (nodeVer) {', guarded)
  fs.writeFileSync(indexPath, index)
}
console.log('Patched iconv-lite for the Workers bundler')
