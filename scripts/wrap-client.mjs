// Wrap the CommonJS client build in the DSH web client loader contract:
//   window.__ModuleLoader__.load({ id, factory: (require) => module.exports })
// The DSH web boot concatenates plugin client files into one classic script;
// a raw ES module there throws "Cannot use import statement outside a module",
// and a single entry that fails to activate makes the whole boot fatal.
import { writeFile, mkdir, readFile } from 'node:fs/promises'
import { build } from 'esbuild'

// The interface carries its own version, so it can notice an older backend still running in DSH.
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const result = await build({
  entryPoints: ['src/client/index.tsx'],
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  charset: 'utf8',
  define: { __AC_CLIENT_VERSION__: JSON.stringify(version) },
  external: ['react'],
  // Keep the editable dictionary grouped by message. Grouping translations
  // by language in the bundle lets gzip reuse nearby words and phrases.
  plugins: [{ name: 'translation-columns', setup(builder) {
    builder.onLoad({ filter: /[/\\]client[/\\]translations\.json$/ }, async ({ path }) => {
      const rows = JSON.parse(await readFile(path, 'utf8'))
      const keys = Object.keys(rows)
      const columns = rows[keys[0]].map((_, i) => keys.map(key => rows[key][i]))
      return { loader: 'js', contents: [
        'const keys = ' + JSON.stringify(keys),
        'const columns = ' + JSON.stringify(columns),
        'export default Object.fromEntries(keys.map((key,i) => [key,columns.map(column => column[i])]))',
      ].join(';') }
    })
  } }],
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: true,
  write: false,
})
const src = result.outputFiles[0].text
if (/^\s*(import|export)\s/m.test(src)) throw new Error('client build still contains ES module syntax')
const body = src.replace(/^"use strict";\s*/, '')
const out = `window.__ModuleLoader__.load({
  id: "dsh-agent-compare",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
${body}
    return module.exports;
  },
});
`
await mkdir('lib', { recursive: true })
await writeFile('lib/client.js', out)
console.log(`lib/client.js: ${Buffer.byteLength(out)} bytes`)
