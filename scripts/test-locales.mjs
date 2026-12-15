import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { launchUiBrowser } from './ui-browser.mjs'
import { createUiHarness } from './preview-ui.mjs'

const harness = await createUiHarness({ port: 0, demoPort: 0 })
const output = process.env.AGENT_COMPARE_UI_ARTIFACTS ?? await mkdtemp(path.join(os.tmpdir(), 'agent-compare-locales-'))
await mkdir(output, { recursive: true })
const check = (condition, message) => { assert.ok(condition, message); assertions++ }
let assertions = 0, browser, page
const errors = []
try {
  const launched = await launchUiBrowser()
  const { engine, channel } = launched
  browser = launched.browser
  page = await browser.newPage({ locale: 'en-GB', viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  page.on('pageerror', error => errors.push(error.message))
  const openSettings = () => page.evaluate(() => window.__openSettings())
  const closeSettings = () => page.evaluate(() => window.__closeSettings())
  const language = async () => { await openSettings(); const select = page.locator('.ac-settings-page .ac-language select'); await select.waitFor({ state: 'visible' }); return select }
  const open = async (state, extra = '') => {
    await page.goto(`${harness.url}/?state=${state}${extra}`)
    await page.waitForFunction(() => window.__registeredSlots?.().includes('settings.section'))
    await page.evaluate(() => window.__openSettings())
    await page.getByRole('combobox', { name: 'Interface language', exact: true }).first().waitFor()
    // Settings is a host modal: close it before using the conversation underneath.
    if (['start', 'closed', 'compose', 'folder-start'].includes(state)) await closeSettings()
    if (state === 'compose' || state === 'folder-start') {
      const toggle = page.getByRole('button', { name: 'A|B comparison mode', exact: true })
      await toggle.waitFor()
      await page.waitForFunction(() => !document.querySelector('.ac-mode-btn').disabled)
      if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click()
      await page.getByRole('region', { name: 'A|B comparison settings', exact: true }).waitFor()
      const expand = page.getByRole('button', { name: 'Expand settings', exact: true })
      if (await expand.isVisible()) await expand.click()
    } else if (!['start', 'blank'].includes(state)) {
      await page.getByRole('dialog', { name: 'AgentCompare' }).waitFor()
      if (state.startsWith('history')) await page.locator('.ac-history[aria-busy="false"]').waitFor()
      else await page.getByRole('region', { name: 'Candidate A', exact: true }).waitFor()
    }
  }

  const showAdvanced = async () => {
    const button = page.locator('.ac-more-settings')
    await button.waitFor({ state: 'visible' })
    if (await button.getAttribute('aria-expanded') === 'false') await button.click()
    await page.locator('.ac-advanced-settings[data-open="true"]').waitFor()
  }

  await open('blank')
  check(await page.getByRole('button', { name: 'Open AgentCompare comparison records', exact: true }).isVisible(), 'settings must expose translated history navigation in a new conversation')
  check(await page.locator('#btn button, #hero-options button').count() === 0, 'the conversation header must contain no AgentCompare language, history or tutorial controls')
  check(await (await language()).inputValue() === 'auto', 'English must follow the preferred browser language without setup')
  await (await language()).selectOption('zh-CN')
  check(await page.getByRole('button', { name: '打开 AgentCompare 比较记录', exact: true }).isVisible() && await page.getByRole('button', { name: '打开 AgentCompare 使用教程', exact: true }).isVisible(), 'language changes must reach the records and tutorial entries in settings')
  await page.reload()
  await page.waitForFunction(() => window.__registeredSlots?.().includes('settings.section'))
  await page.evaluate(() => window.__openSettings())
  await page.getByRole('combobox', { name: '界面语言', exact: true }).first().waitFor()
  check(await page.getByRole('combobox', { name: '界面语言', exact: true }).first().inputValue() === 'zh-CN', 'explicit language choice must survive reload')
  await page.getByRole('combobox', { name: '界面语言', exact: true }).first().selectOption('en')

  await open('compose')
  const editor = page.getByRole('textbox', { name: '需求', exact: true })
  const task = 'Keep this task: 中文 <original>\nSearch and clear.'
  await editor.fill(task)
  await page.getByRole('button', { name: 'Different models · one style', exact: true }).click()
  const models = page.locator('.ac-models select')
  await models.nth(0).selectOption('deepseek/deepseek-chat')
  await models.nth(1).selectOption('deepseek/deepseek-reasoner')
  await showAdvanced()
  const budgetSlider = page.getByRole('slider', { name: 'Generation limit per candidate', exact: true })
  await budgetSlider.focus()
  await budgetSlider.press('Home')
  for (let step = 0; step < 3; step++) await budgetSlider.press('ArrowRight')
  const before = await page.evaluate(() => ({ references: JSON.stringify(window.__input().occurrences), edits: window.__edits.length, commands: window.__commands.length }))
  await (await language()).selectOption('zh-CN')
  check(await editor.inputValue() === task, 'switching language must preserve a multiline task verbatim')
  check(await page.getByLabel('每版生成上限').getAttribute('aria-valuetext') === '60 分钟', 'switching language must retain the selected time limit')
  check(await page.locator('.ac-models select').nth(1).inputValue() === 'deepseek/deepseek-reasoner', 'switching language must retain cross-model selections')
  await page.getByRole('combobox', { name: '界面语言', exact: true }).first().selectOption('en')
  const after = await page.evaluate(() => ({ references: JSON.stringify(window.__input().occurrences), edits: window.__edits.length, commands: window.__commands.length }))
  check(JSON.stringify(before) === JSON.stringify(after), 'language changes must not edit the composer, alter references or start comparisons')
  await closeSettings()
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.getByRole('region', { name: 'Candidate A', exact: true }).waitFor()
  check(await page.locator('.ac-inline iframe').count() === 2, 'English submissions must produce the same two live preview frames')
  const frameUrls = await page.locator('.ac-inline iframe').evaluateAll(frames => frames.map(frame => frame.src))
  const submitted = await page.evaluate(() => JSON.parse(window.__commands.at(-1).line.slice('/ab @ui '.length)))
  check(submitted.task === task && submitted.preferences.models[1].model === 'deepseek-reasoner', 'translated controls must submit the original task and configured routes')
  await page.getByRole('button', { name: 'Choose A', exact: true }).click()
  await page.getByRole('button', { name: 'Review and adopt A', exact: true }).waitFor()
  await page.locator('.ac-inline iframe').evaluateAll(frames => frames.forEach((frame, index) => { frame.dataset.languageIdentity = 'candidate-' + index }))
  const previewInput = page.frameLocator('.ac-inline iframe').first().getByRole('searchbox')
  await previewInput.fill('retained preview input')
  await (await language()).selectOption('zh-CN')
  await page.getByRole('button', { name: '审查并采用 A', exact: true }).waitFor()
  check(JSON.stringify(await page.locator('.ac-inline iframe').evaluateAll(frames => frames.map(frame => frame.src))) === JSON.stringify(frameUrls), 'switching language must not restart either preview')
  check(JSON.stringify(await page.locator('.ac-inline iframe').evaluateAll(frames => frames.map(frame => frame.dataset.languageIdentity))) === JSON.stringify(['candidate-0', 'candidate-1']), 'switching language must retain the actual iframe DOM nodes')
  check(await previewInput.inputValue() === 'retained preview input', 'switching language must retain state inside the live application')
  check(await page.evaluate(() => window.__commands.length) === before.commands + 1, 'switching a running record must not create a second comparison')
  await page.getByRole('combobox', { name: '界面语言', exact: true }).first().selectOption('en')
  await closeSettings()

  for (const [state, expected] of [
    ['judging', 'Interact with real pages in this conversation'],
    ['mixed-preview', "Live previews and saved screenshots · see each candidate's status"],
    ['interrupted-peer', "Some candidates are interactive · see each candidate's status"],
    ['retained', 'Saved acceptance screenshots · static, not interactive'],
    ['running', "Previews are not available yet · see each candidate's status"],
  ]) {
    await open(state)
    check(await page.locator('.ac-compare-tools').innerText().then(text => text.includes(expected)), `${state}: the English preview description must match current availability`)
    if (state === 'retained') {
      check(await page.locator('.ac-shotbar').allTextContents().then(texts => texts.length === 2 && texts.every(text => text.includes('static record') && !text.includes('copy was released'))), 'both concise English captions must identify static records without inferring deletion')
      check(await page.locator('.ac-bar-text').innerText().then(text => text.includes('Adoption was recorded. Target:')), 'English adoption confirmation must retain the word boundary before its target')
      check(await page.locator('.ac-shottools').first().innerText().then(text => text.includes('Desktop acceptance screenshot · static record')), 'the desktop screenshot caption must be a complete translated phrase')
      await openViewControls(page)
      await page.getByRole('button', { name: 'Phone 390', exact: true }).click()
      check(await page.locator('.ac-shottools').first().innerText().then(text => text.includes('Phone acceptance screenshot · static record')), 'the phone screenshot caption must be a complete translated phrase')
    }
  }
  await open('synthesis')
  await page.getByRole('button', { name: 'Combine strengths', exact: true }).click()
  const synthInput = page.getByRole('textbox', { name: 'Synthesis preference (optional, up to 500 characters)', exact: true })
  await synthInput.fill('Keep the shorter labels')
  check(await page.getByRole('button', { name: 'Generate synthesis S', exact: true }).isEnabled()
    && (await page.locator('.ac-synthesis-panel').innerText()).includes('This uses additional model capacity.'), 'English readers see the model cost and can submit an optional preference')
  // The host settings surface is inert while this modal is open. Use the dialog's own selector.
  const synthesisDialog = page.getByRole('dialog', { name: 'AgentCompare', exact: true })
  await synthesisDialog.getByRole('combobox', { name: 'Interface language', exact: true }).selectOption('zh-CN')
  check(await synthesisDialog.getByRole('textbox', { name: /综合偏好/ }).inputValue() === 'Keep the shorter labels', 'changing language preserves the open synthesis draft without making a request')
  await synthesisDialog.getByRole('combobox', { name: '界面语言', exact: true }).selectOption('en')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const state of ['compose', 'judging', 'history', 'recovery', 'retained', 'mixed-preview', 'synthesis-five']) {
      await open(state)
      if (state === 'synthesis-five') await openViewControls(page)
      if (state === 'compose') {
        // The conversation preview resolves separately and can move the next
        // disclosure while a pointer click is being dispatched on narrow screens.
        await page.locator('.ac-context-summary > details > summary').filter({ hasText: 'See what is included' }).waitFor()
        {
          const more = page.getByRole('button', { name: 'More settings', exact: true })
          check(await more.getAttribute('aria-expanded') === 'false', 'advanced settings start collapsed in English at ' + width + 'px')
          await page.screenshot({ path: path.join(output, 'english-essentials-' + width + '.png') })
          await more.click()
          check(await page.getByRole('button', { name: 'Hide more settings', exact: true }).getAttribute('aria-expanded') === 'true', 'the open disclosure is labelled in English')
        }
        const summary = page.locator('.ac-composer-settings details > summary').filter({ hasText: 'Advanced Windows settings' })
        // A native disclosure may already be open after browser state restoration.
        // Open it when needed instead of blindly toggling it closed.
        if (!await summary.locator('..').evaluate(details => details.open)) await summary.click()
        const control = page.getByRole('combobox', { name: 'Windows process compatibility', exact: true })
        await control.waitFor({ state: 'visible' })
        const label = await control.locator('..').evaluate(element => [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim())
        check(label === 'Process compatibility', `visible advanced-setting label must be English at ${width}px: ${label}`)
      }
      const surface = page.locator(state === 'compose' ? '.ac-composer-settings' : '.ac-sheet')
      await page.screenshot({ path: path.join(output, `english-${state}-${width}.png`) })
      const overflow = await surface.evaluate(element => { const root = element.getBoundingClientRect(); return [...element.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && (r.left < root.left - 1 || r.right > root.right + 1) }).slice(0, 5).map(e => ({ tag: e.tagName, class: e.className, text: e.textContent.slice(0, 100), width: e.getBoundingClientRect().width })) })
      check(await surface.evaluate(element => element.scrollWidth <= element.clientWidth + 1), `${state}: English controls must fit ${width}px without horizontal clipping: ${JSON.stringify(overflow)}`)
      const clipped = await surface.locator('button,select,input').evaluateAll(elements => elements.filter(element => {
        const r = element.getBoundingClientRect(), root = element.closest('.ac-sheet,.ac-composer-settings').getBoundingClientRect()
        return r.width && r.height && (r.left < root.left - 1 || r.right > root.right + 1)
      }).map(element => element.textContent || element.getAttribute('aria-label')))
      check(clipped.length === 0, `${state} ${width}px: controls outside the surface: ${JSON.stringify(clipped)}`)
      await page.screenshot({ path: path.join(output, `english-${state}-${width}.png`) })
    }
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await open('reverted-history')
  const restored = page.getByRole('img', { name: 'Candidate A · Desktop acceptance screenshot', exact: true })
  await restored.waitFor()
  await page.waitForFunction(() => [...document.images].some(img => img.alt === 'Candidate A · Desktop acceptance screenshot' && img.complete && img.naturalWidth === 1280))
  check(await restored.evaluate(img => img.getBoundingClientRect().top + 120 < innerHeight), 'English restored history must expose application pixels in the initial phone viewport')
  const largerStatusFont = await page.addStyleTag({ content: '.ac-card-head .ac-label + .ac-pill{font-family:monospace;font-size:13px;letter-spacing:.4px}' })
  check(await page.locator('.ac-card-head').first().evaluate(head => { const label=head.querySelector('.ac-label').getBoundingClientRect(),status=head.querySelector('.ac-label + .ac-pill').getBoundingClientRect();return Math.abs(label.top+label.height/2-status.top-status.height/2)<1 }), 'larger platform font metrics must keep the candidate identity beside its status')
  check(await restored.evaluate(img => img.getBoundingClientRect().top + 120 < innerHeight), 'larger status text must preserve initial application visibility without truncating its facts')
  await page.screenshot({ path: path.join(output, 'results-first-font-metrics-en-phone.png') })
  const widerActionFont = await page.addStyleTag({ content: '.ac-root[lang=en] .ac-bar .ac-btn{letter-spacing:.6px}' })
  check(await restored.evaluate(img => img.getBoundingClientRect().top + 120 < innerHeight), 'wider action text must retain 120 initial application pixels alongside larger status text')
  check(await page.getByRole('button', { name: 'Review and adopt A', exact: true }).evaluate(button => {
    const style = getComputedStyle(button)
    const edges = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, property) => sum + parseFloat(style[property]), 0)
    return button.getBoundingClientRect().height <= 2 * parseFloat(style.lineHeight) + edges + 1
  }), 'the complete primary action must fit two lines under wider font metrics')
  await page.screenshot({ path: path.join(output, 'results-first-action-font-en-phone.png') })
  await widerActionFont.evaluate(style => style.remove())
  await largerStatusFont.evaluate(style => style.remove())
  const adoptionRecord = page.locator('.ac-adoption-record')
  check(await adoptionRecord.locator('summary').first().innerText().then(text => text.includes('Undone') && text.includes('Adoption and recovery record')), 'English compact history must expose its actual undo state')
  await adoptionRecord.locator('summary').first().click()
  await adoptionRecord.getByText('View retained-content locations', { exact: true }).click()
  check((await adoptionRecord.innerText()).includes('.agent-compare-transfer-'), 'compacting successful history must retain access to recovery originals')
  await page.screenshot({ path: path.join(output, 'results-first-reverted-en-phone.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })

  for (const theme of ['light', 'dark']) for (const state of ['compose', 'running', 'judging', 'install-failure', 'revealed', 'recovery', 'undo-recovery', 'history', 'history-damaged', 'foreign', 'retained', 'mixed-preview', 'reverted-history', 'synthesis', 'synthesis-five']) {
    await page.emulateMedia({ colorScheme: theme })
    await open(state, `&theme=${theme}`)
    if (state === 'synthesis') await page.getByRole('button', { name: 'Combine strengths', exact: true }).click()
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
    const result = await page.evaluate(async () => window.axe.run(document.querySelector('[role=dialog]') ?? document.querySelector('.ac-composer-settings'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }))
    check(result.violations.length === 0, `${state} English ${theme}: ${JSON.stringify(result.violations.map(v => ({ id: v.id, elements: v.nodes.map(n => n.target) })))}`)
  }
  await open('install-failure')
  check(await page.getByText('Package registry connection or certificate check failed', { exact: true }).isVisible(), 'English installation failures must explain the actual failure category')
  check(await page.getByText(/Check the network, registry, proxy and certificates/).isVisible(), 'English installation failures must provide an actionable recovery hint')
  await open('project-answers')
  const traceSummary = async () => {
    const toggle = page.locator('[role="dialog"] button.ac-steps-toggle').first()
    // The card is mounted before its separate trace request finishes. Wait
    // for trace data, not merely for the candidate region or step total.
    await toggle.locator('.ac-steps-count').filter({ hasText: /\b(?:thoughts?|tools?)\b/ }).waitFor()
    return toggle.innerText()
  }
  const answerSteps = await traceSummary()
  check(answerSteps.includes('1 thought') && !answerSteps.includes('1 thoughts') && answerSteps.includes('1 step') && !answerSteps.includes('1 steps'), `English step counts must use the singular for one: ${answerSteps}`)
  await open('judging')
  check((await traceSummary()).includes('2 thoughts'), 'English step counts must use the plural for more than one')
  await open('allfailed')
  const failedCandidate = page.getByRole('region', { name: 'Candidate B', exact: true })
  check(await failedCandidate.getByText('Handling the request failed', { exact: true }).isVisible(), 'English failure titles must keep the stage and outcome as separate words')
  check((await page.locator('.ac-bar-text').first().innerText()).includes('usable preview. Review the cause'), 'English sentences assembled from separate strings must keep their spacing')
  check(await failedCandidate.locator('.ac-fail').evaluate(element => !/mono/i.test(getComputedStyle(element).fontFamily)), 'failure explanations must use the interface font; raw logs stay monospace')
  check(await page.getByRole('button', { name: 'Compare again', exact: true }).isVisible(), 'English failures must offer repeating the same requirement')
  await open('reverted-history')
  await page.getByRole('button', { name: '← Comparison records', exact: true }).click()
  const singleHistory = page.getByRole('region', { name: 'Comparison record list', exact: true })
  const singleSearch = singleHistory.getByRole('searchbox', { name: 'Search comparison records' })
  await singleSearch.fill('0a1b2c3d')
  await singleSearch.press('Enter')
  await page.waitForFunction(() => document.querySelector('.ac-history-status')?.innerText.includes('1 record · Search'))
  check(/1\s*comparison$/.test(await singleHistory.locator('.ac-history-totals span').first().innerText()), 'a single history entry uses the English singular in the total')
  check((await singleHistory.getByRole('navigation', { name: 'Record pagination' }).innerText()).includes('1–1 / 1 record'), 'single-entry pagination uses the same English quantity')
  check(!(await singleHistory.innerText()).includes('1 records'), 'the range and filter status agree on the English count')

  await open('history-damaged')
  const original = page.getByRole('button', { name: 'Original diagnostic', exact: true }).first()
  await original.waitFor()
  await original.focus(); await page.keyboard.press('Enter')
  check(await original.getAttribute('aria-expanded') === 'true', 'original diagnostics must remain keyboard-accessible and explicitly expandable')
  check(await page.getByText('JSON 内容不完整或格式错误', { exact: true }).isVisible(), 'unrecognized diagnostic evidence must remain verbatim')
  const close = page.getByRole('button', { name: 'Close (Esc)', exact: true })
  await close.focus(); await page.keyboard.press('Tab')
  check(await page.evaluate(() => document.querySelector('[role=dialog]').contains(document.activeElement)), 'English modal keyboard focus must stay inside the dialog')
  await page.keyboard.press('Escape')
  check(await page.getByRole('dialog').count() === 0, 'English Escape behavior must close the dialog')
  check(await page.evaluate(() => document.activeElement.matches('[data-ac-settings-history]')), 'English close must restore focus to the settings entry that opened the records')

  // Folders outside Git and results without a page read naturally in English.
  await open('folder-start')
  await showAdvanced()
  check((await page.locator('.ac-project-notes').innerText()).includes('This folder is not a Git repository.'), 'the folder note must be translated')
  check(await page.getByRole('button', { name: 'Enable Git in this folder', exact: true }).isVisible(), 'the enable-Git action must be translated')
  await open('folder')
  check(await page.getByRole('region', { name: 'Candidate A answer', exact: true }).isVisible(), 'an answer must be labelled in English')
  check(await page.getByRole('region', { name: 'Files written by candidate B', exact: true }).isVisible(), 'written files must be labelled in English')
  check((await page.getByRole('region', { name: 'Candidate A', exact: true }).innerText()).includes('Finished · Compare by content'), 'a content-judged result must not claim missing checks')
  check(!/[㐀-鿿]/.test(await page.locator('.ac-result-head').first().innerText()), 'result headings must have no untranslated copy')
  check(await page.getByRole('button', { name: 'Copy answer', exact: true }).isVisible() && await page.locator('.ac-md-code').getByRole('button', { name: 'Copy', exact: true }).isVisible(), 'copy actions must be translated')
  check((await page.locator('[role="dialog"]').innerText()).includes('No runnable checks'), 'the evidence summary must be translated')
  await page.screenshot({ path: path.join(output, 'folder-results-en.png') })
  await open('folder-answer')
  check(await page.getByRole('region', { name: 'Candidate A', exact: true }).locator('.ac-picked').innerText() === 'Your pick', 'the pick marker must be translated')
  check((await page.locator('.ac-bar').innerText()).includes("You picked A's answer."), 'the picked-answer bar must be translated')
  check(await page.getByRole('button', { name: 'Continue conversation', exact: true }).isVisible(), 'continuing after a picked answer must be translated')
  check(!/[㐀-鿿]/.test(await page.locator('.ac-bar').innerText()), 'the picked-answer bar must have no untranslated copy')

  // Versions, styles and the blind switch read naturally in English.
  await open('compose')
  await showAdvanced()
  const settings = page.getByRole('region', { name: 'A|B comparison settings' })
  await settings.getByRole('button', { name: 'One model · different styles', exact: true }).click()
  await settings.getByRole('button', { name: '3 versions', exact: true }).click()
  await settings.getByRole('group', { name: 'Styles of the versions', exact: true }).locator('select').nth(2).waitFor()
  check(await settings.getByRole('group', { name: 'Styles of the versions', exact: true }).locator('select').count() === 3, 'the style choices must be labelled in English')
  check(await settings.getByLabel('Style 3', { exact: true }).locator('option:checked').innerText() === 'Minimal', 'style names must be translated')
  check(await settings.getByRole('button', { name: 'Blind', exact: true }).isVisible() && await settings.getByRole('button', { name: 'Open', exact: true }).isVisible(), 'the blind switch must be translated')
  check((await settings.innerText()).includes('Generate 3 candidates. Usage depends on the task and model.'), 'the usage hint must be translated with the selected count')
  check(await settings.getByRole('button', { name: '4 versions', exact: true }).getAttribute('title') === 'Generate 4 candidates. Usage depends on the task and model.', 'each candidate-count control must have an English hint')
  check(!/[㐀-鿿]/.test(await settings.locator('.ac-style-row').innerText()), 'the style row must have no untranslated copy')
  await page.screenshot({ path: path.join(output, 'settings-versions-en.png') })
  await open('four')
  check(await page.getByRole('button', { name: 'None of these', exact: true }).isVisible(), 'rejecting all four versions must not use the two-option word Neither')
  check(await page.getByRole('button', { name: 'All side by side', exact: true }).isVisible() && await page.getByRole('button', { name: 'Focus D', exact: true }).isVisible(), 'layout choices for four versions must be translated')
  await page.getByRole('region', { name: 'Candidate B', exact: true }).getByRole('button', { name: 'Set aside', exact: true }).click()
  check(await page.getByRole('button', { name: 'Restore B', exact: true }).isVisible() && (await page.locator('.ac-bar').innerText()).includes('(B set aside)'), 'narrowing down must be translated')
  await open('four-open')
  const styleLabels = await page.locator('.ac-strategy').allTextContents()
  check(styleLabels.length === 4 && styleLabels.every(text => !/[㐀-鿿]/.test(text)) && styleLabels.some(text => text.includes('Minimal')) && styleLabels.some(text => text.includes('Vibrant')), 'every revealed preset style must follow the English interface language')
  check(!/[㐀-鿿]/.test(await page.locator('.ac-bar').innerText()) && !(await page.locator('.ac-bar').innerText()).includes('reveal'), 'an open comparison bar must be translated and promise no reveal')
  await page.emulateMedia({ colorScheme: 'light' })
  // Verify all additional UI languages against visible controls, not just dictionary keys.
  const localized = [
    ['ja', '表示言語', '候補 A', 'ミニマル'],
    ['ko', '인터페이스 언어', '후보 A', '미니멀'],
    ['es', 'Idioma de la interfaz', 'Opción A', 'Minimalista'],
    ['pt-BR', 'Idioma da interface', 'Opção A', 'Minimalista'],
    ['fr', 'Langue de l’interface', 'Version A', 'Minimaliste'],
    ['de', 'Sprache der Oberfläche', 'Variante A', 'Minimalistisch'],
    ['tr', 'Arayüz dili', 'Aday A', 'Minimal'],
    ['ru', 'Язык интерфейса', 'Вариант A', 'Минималистичный'],
    ['ar', 'لغة الواجهة', 'النسخة A', 'بسيط'],
  ]
  const languageSelect = page.locator('dialog[open] .ac-language select')
  for (const [locale, name, candidate, minimal] of localized) {
    await languageSelect.selectOption(locale)
    await page.getByRole('combobox', { name, exact: true }).first().waitFor()
    const candidateRegion = page.getByRole('region', { name: candidate, exact: true })
    await candidateRegion.waitFor()
    check(await candidateRegion.evaluate((element, language) => getComputedStyle(element).direction === (language === 'ar' ? 'rtl' : 'ltr'), locale), locale + ' must honor reading direction')
    check(await languageSelect.inputValue() === locale, locale + ' must synchronize the visible language selector')
    check(await candidateRegion.evaluate((element, language) => element.closest('[lang]')?.lang === language, locale), locale + ' must be announced to assistive technology')
    check((await page.locator('.ac-strategy').allTextContents()).some(text => text.includes(minimal)), locale + ' must localize revealed styles')
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), locale + ' must not create page-level horizontal overflow')
  }
  await languageSelect.selectOption('en')
  await page.setViewportSize({ width: 390, height: 844 })
  await open('compose')
  await showAdvanced()
  for (const [locale, name] of localized) {
    await openSettings()
    await page.locator('.ac-settings-page .ac-language select').selectOption(locale)
    await page.getByRole('combobox', { name, exact: true }).first().waitFor()
    await closeSettings()
    const panel = page.locator('.ac-composer-settings')
    // Switching writing direction can move a selected button without resizing its container.
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))))
    const positions = await panel.locator('.ac-seg.ac-lensed').evaluateAll(groups => groups.flatMap(group => {
      const button = group.querySelector(':scope > button.on')
      if (!button || !button.offsetWidth) return []
      return [group.dataset.lens === [button.offsetLeft, button.offsetTop, button.offsetWidth, button.offsetHeight].join(',')]
    }))
    check(positions.length > 0 && positions.every(Boolean), locale + ' must place every highlight on its selected button')
    check(await panel.evaluate((el, language) => el.dir === (language === 'ar' ? 'rtl' : 'ltr'), locale), locale + ' settings must announce their direction')
    check(await panel.evaluate(root => root.scrollWidth <= root.clientWidth + 1), locale + ' settings must fit at 390px')
    const clipped = await panel.locator('button,select,input').evaluateAll(elements => elements.filter(element => {
      const r = element.getBoundingClientRect(), root = element.closest('.ac-composer-settings').getBoundingClientRect()
      return r.width && r.height && (r.left < root.left - 1 || r.right > root.right + 1)
    }).map(element => element.textContent || element.getAttribute('aria-label')))
    check(clipped.length === 0, locale + ' controls must stay within the settings strip: ' + JSON.stringify(clipped))
    await page.screenshot({ path: path.join(output, 'composer-' + locale + '-390.png') })
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await openSettings()
  await page.locator('.ac-settings-page .ac-language select').selectOption('en')
  await closeSettings()
  await open('recovery')
  for (const [locale, style] of [['ru', 'Сдержанный'], ['ar', 'متحفّظ'], ['en', 'Conservative']]) {
    await page.locator('dialog[open] .ac-language select').selectOption(locale)
    const record = page.locator('details.ac-banner').filter({ has: page.locator('.ac-decision-result') }).first()
    await record.waitFor()
    if (!await record.evaluate(element => element.open)) await record.locator('summary').first().click()
    const result = record.locator('.ac-decision-result')
    await result.filter({ hasText: style }).waitFor()
    const summary = await result.innerText()
    check(summary.includes('A (' + style + ')') && !/[（）。，]/.test(summary), locale + ' must localize the selected style and punctuation: ' + summary)
    const recovery = await page.locator('.ac-bar-text').first().innerText()
    check(!/\.\p{Letter}/u.test(recovery), locale + ' recovery sentences must be separated')
    await page.screenshot({ path: path.join(output, 'recovery-' + locale + '.png') })
  }
  check(errors.length === 0, `unexpected browser errors: ${errors.join('; ')}`)
  console.log(JSON.stringify({ localeAssertions: assertions, screenshots: output, browser: browser.version(), engine, channel, locale: 'en-GB', languages: ['zh-CN', 'en', ...localized.map(row => row[0])] }))
} catch (error) {
  await page?.screenshot({ path: path.join(output, 'language-failure.png') }).catch(() => {})
  const stepSummaries = await page?.locator('[role="dialog"] button.ac-steps-toggle').allTextContents().catch(() => [])
  await writeFile(path.join(output, 'language-failure.json'), JSON.stringify({ localeAssertions: assertions, message: error.message, browser: browser?.version(), pageErrors: errors, stepSummaries }, null, 2))
  throw error
} finally { await browser?.close(); await harness.close() }

async function openViewControls(page) {
  const trigger=page.locator('.ac-view-trigger:visible').first()
  if(await trigger.count() && await trigger.getAttribute('aria-expanded')==='false') await trigger.click()
}
