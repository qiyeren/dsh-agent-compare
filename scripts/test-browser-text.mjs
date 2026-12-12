import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { runBrowserCheck } from '../lib/core/checks.js'

const output = await mkdtemp(path.join(os.tmpdir(), 'ac-browser-text-'))
const server = createServer((request, response) => {
  if (request.url === '/favicon.ico') { response.writeHead(204).end(); return }
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  if (request.url === '/viewport-overflow' || request.url === '/body-overflow') {
    const rootStyle = request.url === '/body-overflow' ? 'overflow:hidden' : ''
    response.end('<!doctype html><html style="' + rootStyle + '"><body style="height:0;overflow:hidden">Page-level message</body></html>')
    return
  }
  response.end(`<!doctype html><html><body>
    <p>Account <strong>settings</strong></p><p hidden>Private draft</p>
    <p style="display:none">Hidden confirmation</p><p id="ready"></p>
    <p style="opacity:0">Pending <em>approval</em></p>
    <p style="opacity:0">Receipt available</p><p>Receipt <strong>available</strong></p>
    <p>Final <span style="opacity:0">settlement</span></p>
    <p style="opacity:0">Sequential tokens</p><div>Sequential</div><div>tokens</div>
    <p style="text-transform:uppercase">audit <b>complete</b><i style="opacity:0"> private</i></p>
    <p><span style="display:contents">Nested <b>details</b></span></p>
    <div style="visibility:hidden"><span style="visibility:visible">Visible exception</span></div>
    <p id="fade" style="opacity:0">Ready after fade</p>
    <div style="display:contents"><span>Inline bridge</span> <b>inside contents</b></div>
    <noscript>Inactive fallback content</noscript>
    <p style="position:absolute;clip:rect(0px,0px,0px,0px)">Visually concealed announcement</p>
    <p style="clip-path:inset(50%)">Zero-area inset message</p>
    <p style="clip-path:inset(10%)">Partly clipped visible title</p>
    <div style="position:relative;height:0;overflow:hidden"><p>Zero-height panel text</p></div>
    <p style="transform:scale(0)">Zero-scale paragraph</p>
    <div style="height:0;overflow:hidden">Collapsed static accordion</div>
    <div style="width:0;overflow:clip;white-space:nowrap">Static horizontal clip</div>
    <p style="clip-path:circle(0px at center)">Collapsed circular clip</p>
    <p style="clip-path:ellipse(30px 0% at center)">Collapsed elliptical clip</p>
    <div style="height:0;overflow:hidden"><p style="position:absolute;top:450px">Absolute visible outside overflow</p></div>
    <div style="position:relative;height:0;overflow:hidden"><p style="position:fixed;top:510px">Fixed visible outside overflow</p></div>
    <div style="height:0;overflow:hidden">Hidden beside a floating hint
      <div><strong>Hidden on the path to a fixed hint</strong>
        <p style="position:absolute;top:560px">Visible floating hint</p>
        <p style="position:fixed;top:608px">Visible fixed hint</p>
      </div>
    </div>
    <div style="height:0;overflow:hidden;position:relative">
      <p style="position:absolute;top:0">Hidden in its own containing block</p>
      <p style="position:fixed;top:656px">Visible with a different containing block</p>
    </div>
    <div style="height:0;overflow:clip;overflow-clip-margin:28px">Visible within the extended clip edge</div>
    <p><span style="position:relative;overflow:hidden">Readable inline fragment</span></p>
    <button id="save">Save</button><p id="status" role="status"></p>
    <script>
      setTimeout(() => document.querySelector('#ready').textContent = ['Page','ready'].join(' '), 1100)
      document.querySelector('#save').onclick = () => setTimeout(() =>
        document.querySelector('#status').textContent = ['Changes','saved'].join(' '), 600)
      setTimeout(() => { document.querySelector('#fade').style.opacity = '1' }, 1800)
      const internalLabel = 'Internal marker'
    </script>
  </body></html>`)
})
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  const exercise = (name, expectText, steps) => runBrowserCheck(url, { expectText, steps, mobileShot: false }, path.join(output, name + '.png'))
  const shown = await exercise('shown', 'Page ready', [{ expectText: 'Account settings' }, { click: '#save' }, { expectText: 'Changes saved' }])
  assert.equal(shown.outcome, 'passed', shown.reason)
  assert.ok(shown.steps.every(step => step.ok))
  const hidden = await exercise('hidden', 'Private draft', [{ expectText: 'Hidden confirmation' }, { expectText: 'Internal marker' }, { expectText: 'Absent text' }])
  assert.equal(hidden.outcome, 'failed')
  assert.match(hidden.reason, /Private draft/)
  assert.deepEqual(hidden.steps.map(step => step.ok), [false, false, false])
  const faded = await exercise('faded', 'Ready after fade', [
    { expectText: 'Receipt available' }, { expectText: 'AUDIT COMPLETE' },
    { expectText: 'Nested details' }, { expectText: 'Visible exception' },
  ])
  assert.equal(faded.outcome, 'passed', faded.reason)
  const transparent = await exercise('transparent', 'Pending approval', [{ expectText: 'Final settlement' }, { expectText: 'Sequential tokens' }])
  assert.equal(transparent.outcome, 'failed', 'Text inside a fully transparent parent must not qualify a page')
  assert.match(transparent.reason, /Pending approval/)
  assert.equal(transparent.steps[0].ok, false, 'A partially transparent phrase must not qualify an interaction')
  assert.equal(transparent.steps[1].ok, false, 'A hidden sentence cannot borrow visible words from different paragraphs')
  const clipped = await exercise('clipped', 'Inline bridge inside contents', [
    { expectText: 'Visually concealed announcement' },
    { expectText: 'Zero-area inset message' },
    { expectText: 'Zero-height panel text' },
    { expectText: 'Zero-scale paragraph' },
    { expectText: 'Partly clipped visible title' },
    { expectText: 'Readable inline fragment' },
    { expectText: 'Collapsed static accordion' },
    { expectText: 'Static horizontal clip' },
    { expectText: 'Collapsed circular clip' },
    { expectText: 'Collapsed elliptical clip' },
    { expectText: 'Absolute visible outside overflow' },
    { expectText: 'Fixed visible outside overflow' },
  ])
  assert.equal(clipped.outcome, 'failed')
  assert.ok(!clipped.reason.includes('Inline bridge inside contents'))
  assert.deepEqual(clipped.steps.map(step => step.ok), [
    false, false, false, false, true, true,
    false, false, false, false, true, true,
  ])
  const mixed = await exercise('mixed-overflow', 'Visible floating hint', [
    { expectText: 'Hidden beside a floating hint' },
    { expectText: 'Hidden on the path to a fixed hint' },
    { expectText: 'Visible fixed hint' },
    { expectText: 'Hidden in its own containing block' },
    { expectText: 'Visible with a different containing block' },
    { expectText: 'Visible within the extended clip edge' },
  ])
  assert.equal(mixed.outcome, 'failed')
  assert.ok(!mixed.reason.includes('Visible floating hint'))
  assert.deepEqual(mixed.steps.map(step => step.ok), [false, false, true, false, true, true])
  const viewportOverflow = await runBrowserCheck(url, {
    path: '/viewport-overflow', expectText: 'Page-level message', mobileShot: false,
  }, path.join(output, 'viewport-overflow.png'))
  assert.equal(viewportOverflow.outcome, 'passed', viewportOverflow.reason)
  const bodyOverflow = await runBrowserCheck(url, {
    path: '/body-overflow', expectText: 'Page-level message', mobileShot: false,
  }, path.join(output, 'body-overflow.png'))
  assert.equal(bodyOverflow.outcome, 'failed')
  assert.match(bodyOverflow.reason, /Page-level message/)
  console.log('Rendered text verified across delayed actions, concealed boxes and duplicate messages.')
} finally {
  server.closeAllConnections()
  if (server.listening) await new Promise(resolve => server.close(resolve))
  await rm(output, { recursive: true, force: true })
}
