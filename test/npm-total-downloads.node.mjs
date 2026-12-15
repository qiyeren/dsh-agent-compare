import { updateReadmeBadgeLabels, collectGitHubStars, renderStarsBadge, renderDownloadBadge, renderMarketBadge, renderDshSoBadge } from '../scripts/metric-badges.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {collectTotal, lifetimeTotal, renderTotal, renderBadge} from '../scripts/npm-total-downloads.mjs'

test('lifetime coverage includes older days rather than a rolling window', () => {
  const rows = Array.from({length: 400}, (_, index) => ({day: new Date(Date.UTC(2025,0,1) + index * 86400000).toISOString().slice(0,10), downloads: 2}))
  assert.equal(lifetimeTotal(rows[0].day, rows.at(-1).day, rows).total, 800)
})
test('zero is accepted only as a present daily observation', () => {
  assert.equal(lifetimeTotal('2026-11-10','2026-11-11',[{day:'2026-11-10',downloads:9779},{day:'2026-11-11',downloads:0}]).total,9779)
  assert.throws(()=>lifetimeTotal('2026-11-10','2026-11-11',[{day:'2026-11-10',downloads:9779}]),/Missing/)
})
test('duplicate, negative and fractional source values are rejected', () => {
  for(const rows of [[{day:'2026-11-11',downloads:1},{day:'2026-11-11',downloads:1}],[{day:'2026-11-11',downloads:-1}],[{day:'2026-11-11',downloads:1.5}]]) {
    assert.throws(()=>lifetimeTotal('2026-11-11','2026-11-11',rows))
  }
})
test('an unreported future day is not appended as zero', () => {
  assert.throws(()=>lifetimeTotal('2026-11-11','2026-11-11',[{day:'2026-11-11',downloads:156},{day:'2026-11-12',downloads:0}]),/outside/)
})
test('invalid dates and unsafe totals are rejected', () => {
  assert.throws(()=>lifetimeTotal('2026-02-30','2026-03-01',[]))
  assert.throws(()=>lifetimeTotal('2026-11-10','2026-11-11',[{day:'2026-11-10',downloads:Number.MAX_SAFE_INTEGER},{day:'2026-11-11',downloads:1}]),/precision/)
})
test('collector uses the publication day and the official available cutoff', async () => {
  const urls=[]
  const get=async url=>{
    urls.push(url)
    if(url.includes('registry.npmjs.org'))return{name:'dsh-agent-compare',time:{created:'2026-11-10T12:00:00Z'}}
    if(url.includes('point/last-day'))return{package:'dsh-agent-compare',start:'2026-11-11',end:'2026-11-11',downloads:156}
    return{package:'dsh-agent-compare',start:'2026-11-10',end:'2026-11-11',downloads:[{day:'2026-11-10',downloads:9779},{day:'2026-11-11',downloads:156}]}
  }
  const data=await collectTotal(get,'2026-11-13T00:00:00Z')
  assert.equal(data.total,9935)
  assert.equal(data.asOf,'2026-11-11')
  assert.ok(urls.some(x=>x.includes('/range/2026-11-10:2026-11-11/')))
})
test('unavailable sources and inconsistent point/range results fail closed', async () => {
  await assert.rejects(collectTotal(async()=>{throw Error('unavailable')}),/unavailable/)
  const get=async url=>url.includes('registry.npmjs.org')?{name:'dsh-agent-compare',time:{created:'2026-11-11T00:00:00Z'}}:
    url.includes('point/last-day')?{package:'dsh-agent-compare',start:'2026-11-11',end:'2026-11-11',downloads:156}:
    {package:'dsh-agent-compare',start:'2026-11-11',end:'2026-11-11',downloads:[{day:'2026-11-11',downloads:0}]}
  await assert.rejects(collectTotal(get,'2026-11-13T00:00:00Z'),/disagree/)
})
test('collector keeps the full lifetime when it exceeds one API range', async () => {
  const ranges=[]
  const get=async url=>{
    if(url.includes('registry.npmjs.org'))return{name:'dsh-agent-compare',time:{created:'2025-01-01T12:00:00Z'}}
    if(url.includes('point/last-day'))return{package:'dsh-agent-compare',start:'2026-11-11',end:'2026-11-11',downloads:1}
    const [start,end]=new URL(url).pathname.split('/')[3].split(':')
    ranges.push({start,end})
    const downloads=[]
    for(let time=Date.parse(start+'T00:00:00Z');time<=Date.parse(end+'T00:00:00Z');time+=86400000)downloads.push({day:new Date(time).toISOString().slice(0,10),downloads:1})
    return{package:'dsh-agent-compare',start,end,downloads}
  }
  const data=await collectTotal(get,'2026-11-13T00:00:00Z')
  assert.equal(data.total,(Date.parse('2026-11-11')-Date.parse('2025-01-01'))/86400000+1)
  assert.equal(ranges.length,2)
  assert.ok(ranges.every(r=>(Date.parse(r.end)-Date.parse(r.start))/86400000<365))
})
test('card and badge expose the same complete lifetime number and coverage', () => {
  const snapshot={firstDay:'2026-11-10',asOf:'2026-11-11',total:9935,daily:[{day:'2026-11-10',downloads:9779},{day:'2026-11-11',downloads:156}]}
  for(const theme of ['light','dark'])for(const mobile of [false,true]){
    const svg=renderTotal(snapshot,theme,mobile)
    assert.ok(svg.includes('9,935')&&svg.includes('2026-11-10')&&svg.includes('2026-11-11'))
    assert.ok(!svg.includes('<polyline'))
  }
  assert.ok(renderBadge(snapshot).includes('9,935'))
  assert.throws(()=>renderTotal({...snapshot,total:156}),/differs/)
})

test('star refresh requires the named GitHub repository and a nonnegative integer count', async () => {
  const at = '2026-11-19T01:30:00.000Z'
  const repository = 'lijiaqi-AI-Product-Manager/dsh-agent-compare'
  const get = async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/' + repository)
    assert.equal(options.redirect, 'error')
    return { ok: true, json: async () => ({ full_name: repository, stargazers_count: 433 }) }
  }
  const snapshot = await collectGitHubStars(get, at)
  assert.equal(snapshot.checkedAt, at)
  assert.match(renderStarsBadge(snapshot), /433/)
  await assert.rejects(() => collectGitHubStars(async () => ({ ok: false, status: 403 })), /403/)
  await assert.rejects(() => collectGitHubStars(async () => ({ ok: true, json: async () => ({ full_name: 'unrelated/repo', stargazers_count: 433 }) })))
  assert.throws(() => renderStarsBadge({ ...snapshot, stars: -1 }), /Invalid metric/)
})

test('new artwork shows the lifetime value and qualifies each rank with its own date', () => {
  const total = renderDownloadBadge({ total: 176840, firstDay: '2026-11-03', asOf: '2026-11-17' })
  assert.match(total, /176,840/)
  assert.match(total, /npm download\/下载量/)
  const market = { source: 'https://dshmarket.com/categories/workflow/', asOf: '2026-11-17', position: 1 }
  assert.match(renderMarketBadge(market), />#1<\/text>/)
  assert.match(renderMarketBadge(market), />DSH插件市场下载榜<\/text>/)
  assert.match(renderMarketBadge(market), />Workflow download<\/text>/)
  assert.throws(() => renderMarketBadge({ ...market, source: 'https://dshmarket.com/#popular' }))
  assert.match(renderMarketBadge(market), /Snapshot 2026-11-17/)
  assert.throws(() => renderMarketBadge({ ...market, asOf: '2026-11-31' }), /Invalid metric date/)
  const dshSo = {
    source: 'https://www.dsh.so/artifact/dsh-agent-compare/',
    asOf: '2026-11-18',
    weeklyDownloadsPosition: 7,
    totalDownloadsPosition: 19,
  }
  assert.match(renderDshSoBadge(dshSo, 'downloads'), /Weekly downloads #7/)
  assert.match(renderDshSoBadge(dshSo, 'total'), /Total downloads #19/)
  assert.match(renderDshSoBadge(dshSo, 'total'), /2026-11-18/)
})

test('badge values follow the snapshots and keep translated labels and destinations', () => {
  const base = 'https://raw.githubusercontent.com/lijiaqi-AI-Product-Manager/dsh-agent-compare/main/assets/statistics/'
  const labels = [
    ['github-stars', 'GitHub stars'],
    ['npm-total-highlight', 'Requêtes de téléchargement npm · 1\u202f234'],
    ['dsh-market-workflow-download', '工作流第 4 名'],
    ['dshso-weekly-download-rank', '週間 DL 4位'],
    ['dshso-total-download-rank', '누적 다운로드 33위'],
  ]
  const badges = labels.map(([asset, alt]) => '[![' + alt + '](' + base + asset + '.svg)](https://example.org/board)')
  const guide = [...badges, '', 'Keep #4 in the rest of the guide.'].join('\n')
  const ranks = { dshMarket: { position: 1 }, dshSo: { weeklyDownloadsPosition: 3, totalDownloadsPosition: 38 } }
  const render = text => updateReadmeBadgeLabels(text, 'fr', 0, 249799, ranks)
  const next = render(guide)
  assert.ok(next.includes('GitHub stars · 0]'))
  assert.ok(next.includes('Requêtes de téléchargement npm · ' + (249799).toLocaleString('fr') + ']'))
  assert.ok(next.includes('工作流第 1 名]') && next.includes('週間 DL 3位]') && next.includes('누적 다운로드 38위]'))
  assert.ok(next.endsWith('Keep #4 in the rest of the guide.'))
  assert.equal((next.match(/https:\/\/example\.org\/board/g) ?? []).length, 5)
  assert.equal(render(next), next)
  assert.throws(() => render(guide.replace(badges[0], '')), /Missing README badge/)
  assert.throws(() => render(guide + '\n' + badges[0]), /Duplicate README badge/)
  assert.throws(() => render(guide.replace('工作流第 4 名', '工作流')), /Missing rank/)
})
