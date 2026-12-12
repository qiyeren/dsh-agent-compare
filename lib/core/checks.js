var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { runProjectProcess } from './project-process.js';
import { diagnosticText, ProcessStopError } from './proc.js';
const tailOf = (s, n = 1500) => (s.length > n ? s.slice(-n) : s);
/** How many of one version's check commands run at the same time. */
export const CHECK_CONCURRENCY = 3;
/**
 * Run the shared check commands. They are independent of each other, so up
 * to CHECK_CONCURRENCY run at once; results keep the configured order.
 */
export async function runCommandChecks(dir, spec, signal, prepare) {
    const results = new Array(spec.commands.length);
    const one = async (index) => {
        const cmd = spec.commands[index];
        const started = Date.now();
        if (signal?.aborted) {
            results[index] = { name: cmd.name, outcome: 'skipped', durationMs: 0, tail: '', reason: 'cancelled' };
            return;
        }
        try {
            const r = await runProjectProcess(cmd.argv, {
                cwd: dir,
                env: { CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' },
                timeoutMs: cmd.timeoutMs ?? 180_000,
                ...(signal === undefined ? {} : { signal }),
            }, prepare);
            const outcome = r.timedOut ? 'timeout' : r.aborted ? 'skipped' : r.code === 0 ? 'passed' : 'failed';
            results[index] = { name: cmd.name, outcome, durationMs: Date.now() - started, tail: diagnosticText((r.code === 0 ? `${r.stdout}\n${r.stderr}` : `${r.stderr}\n${r.stdout}`).trim()), ...(r.aborted ? { reason: 'cancelled' } : {}) };
        }
        catch (error) {
            if (error instanceof ProcessStopError)
                throw error;
            results[index] = { name: cmd.name, outcome: 'failed', durationMs: Date.now() - started, tail: '', reason: error.message };
        }
    };
    let next = 0;
    const worker = async () => { while (next < spec.commands.length)
        await one(next++); };
    await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, spec.commands.length) }, worker));
    return results;
}
const STEP_TIMEOUT = 5_000;
/** Runs inside the candidate page. Reading the result must preserve selection, focus and scroll. */
function containsRenderedText(expected) {
    const body = document.body;
    if (!body?.getClientRects().length)
        return false;
    const rendered = body.innerText;
    if (!rendered.includes(expected))
        return false;
    function concealsText(element, style = getComputedStyle(element)) {
        if (style.opacity === '0')
            return true;
        // The legacy rect() applies only to absolutely positioned boxes.
        if (style.position === 'absolute' || style.position === 'fixed') {
            const coordinates = /^rect\((.*)\)$/.exec(style.clip)?.[1]?.split(/[,\s]+/).map(Number.parseFloat);
            if (coordinates?.length === 4) {
                const [top, right, bottom, left] = coordinates;
                if (top >= bottom || left >= right)
                    return true;
            }
        }
        // Recognize zero-area inline clips without treating partly visible boxes
        // or content reached by ordinary scrolling as hidden.
        const transformed = style.transform !== 'none' || (!!style.scale && style.scale !== 'none');
        const circularRadius = /^circle\(([^)\s]+)/.exec(style.clipPath)?.[1];
        const ellipseRadii = /^ellipse\(([^)\s]+)\s+([^)\s]+)/.exec(style.clipPath);
        const zero = (radius) => radius === '0px' || radius === '0%' || radius === '0';
        if (zero(circularRadius) || zero(ellipseRadii?.[1]) || zero(ellipseRadii?.[2]))
            return true;
        const inset = /^inset\(([^()]+)\)$/.exec(style.clipPath)?.[1]?.split(/\s+round\s+/)[0]?.trim();
        if (inset || transformed) {
            const { width, height } = element.getBoundingClientRect();
            if (transformed && (width === 0 || height === 0))
                return true;
            if (inset) {
                const values = inset.split(/\s+/);
                const [top, right = top, bottom = top, left = right] = values;
                const collapsed = (a, b, size) => {
                    if (a?.endsWith('%') && b?.endsWith('%'))
                        return Number.parseFloat(a) + Number.parseFloat(b) >= 100;
                    if (transformed)
                        return false;
                    const pixels = (v) => v?.endsWith('%') ? Number.parseFloat(v) * size / 100 : v?.endsWith('px') ? Number.parseFloat(v) : NaN;
                    return pixels(a) + pixels(b) >= size;
                };
                if (values.length <= 4 && (collapsed(top, bottom, height) || collapsed(left, right, width)))
                    return true;
            }
        }
        return false;
    }
    const root = document.documentElement;
    const rootStyle = getComputedStyle(root);
    const bodyStyle = getComputedStyle(body);
    if (concealsText(root, rootStyle) || concealsText(body, bodyStyle))
        return false;
    // HTML can use the body's overflow on the viewport instead of its box.
    const bodyOverflowAtViewport = rootStyle.overflowX === 'visible' && rootStyle.overflowY === 'visible'
        && rootStyle.contain === 'none' && bodyStyle.contain === 'none';
    const descendants = body.querySelectorAll('*');
    const elements = bodyOverflowAtViewport ? descendants : [body, ...descendants];
    // Keep browser-native text layout, with a separate overflow boundary for
    // each positioned subtree that can paint outside its clipping ancestor.
    const concealed = new Set();
    const mixed = new Set();
    const clippedText = new Set();
    const overflowClips = new Map();
    const positioned = [];
    const markAncestors = (element) => {
        for (let parent = element.parentElement; parent && !mixed.has(parent); parent = parent.parentElement)
            mixed.add(parent);
    };
    const markConcealed = (element) => {
        concealed.add(element);
        markAncestors(element);
    };
    const clipsOverflow = (overflow) => overflow === 'hidden' || overflow === 'clip';
    for (const element of elements) {
        const style = element === body ? bodyStyle : getComputedStyle(element);
        if (concealsText(element, style)) {
            if (!element.getClientRects().length)
                continue;
            const text = element instanceof HTMLElement ? element.innerText : element.textContent;
            if (text?.trim())
                markConcealed(element);
            continue;
        }
        const position = style.position;
        if (element instanceof HTMLElement && (position === 'absolute' || position === 'fixed') && element.getClientRects().length) {
            positioned.push(element);
        }
        const { overflowX, overflowY } = style;
        if (style.display === 'inline' || (!clipsOverflow(overflowX) && !clipsOverflow(overflowY)))
            continue;
        const margin = style.overflowClipMargin.split(' ');
        const expandsClip = margin.some(value => Number.parseFloat(value) > 0);
        const collapsed = (overflow, borderStart, borderEnd) => overflow === 'hidden'
            || (overflow === 'clip' && !expandsClip && (!margin.includes('border-box')
                || Number.parseFloat(borderStart) + Number.parseFloat(borderEnd) === 0));
        if ((clipsOverflow(overflowY) && element.clientHeight === 0 && collapsed(overflowY, style.borderTopWidth, style.borderBottomWidth))
            || (clipsOverflow(overflowX) && element.clientWidth === 0 && collapsed(overflowX, style.borderLeftWidth, style.borderRightWidth))) {
            if (element.getClientRects().length)
                overflowClips.set(element, []);
        }
    }
    // From an out-of-flow box to its containing block, intermediate overflow
    // boxes do not clip it. Its in-flow siblings still belong to those clips.
    for (const element of positioned) {
        const containingBlock = element.offsetParent;
        for (let parent = element.parentElement; parent && parent !== containingBlock; parent = parent.parentElement) {
            overflowClips.get(parent)?.push(element);
        }
    }
    for (const [clip, escapes] of overflowClips) {
        if (!escapes.length) {
            markConcealed(clip);
            continue;
        }
        const escaping = new Set(escapes);
        const paths = new Set();
        for (const element of escapes) {
            for (let parent = element.parentElement; parent && parent !== clip && !paths.has(parent); parent = parent.parentElement)
                paths.add(parent);
        }
        const recordClippedContents = (element) => {
            mixed.add(element);
            clippedText.add(element);
            for (const child of element.children) {
                if (escaping.has(child))
                    continue;
                if (paths.has(child))
                    recordClippedContents(child);
                else
                    markConcealed(child);
            }
        };
        markAncestors(clip);
        recordClippedContents(clip);
    }
    if (!concealed.size && !clippedText.size)
        return true;
    // Ignore layout whitespace only to locate concealed characters within the
    // browser's native rendered text.
    const compact = (value) => value.replace(/[ \t\r\n\f]/g, '');
    const hidden = [];
    let characters = '';
    let visibleMatch = false;
    const read = (element) => {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.contentVisibility === 'hidden')
            return;
        if (style.display !== 'contents' && !element.getClientRects().length)
            return;
        if (concealed.has(element)) {
            const from = characters.length;
            characters += compact(element instanceof HTMLElement ? element.innerText : element.textContent ?? '');
            hidden.push([from, characters.length]);
        }
        else if (!mixed.has(element) && style.display !== 'contents' && element instanceof HTMLElement) {
            const text = element.innerText;
            if (text.includes(expected))
                visibleMatch = true;
            characters += compact(text);
        }
        else {
            for (const child of element.childNodes) {
                if (child instanceof Element)
                    read(child);
                else if (child.nodeType === Node.TEXT_NODE && style.visibility === 'visible') {
                    let value = child.nodeValue ?? '';
                    if (style.textTransform === 'uppercase')
                        value = value.toUpperCase();
                    else if (style.textTransform === 'lowercase')
                        value = value.toLowerCase();
                    else if (style.textTransform === 'capitalize')
                        value = value.replace(/(^|\s)(\p{L})/gu, (_, space, letter) => space + letter.toUpperCase());
                    const from = characters.length;
                    characters += compact(value);
                    if (clippedText.has(element) && from < characters.length)
                        hidden.push([from, characters.length]);
                }
            }
        }
    };
    read(body);
    if (visibleMatch)
        return true;
    if (!expected.length || characters !== compact(rendered))
        return false;
    let prior = 0, offset = 0, interval = 0;
    const width = compact(expected).length;
    for (let i = rendered.indexOf(expected); i >= 0; i = rendered.indexOf(expected, i + 1)) {
        offset += compact(rendered.slice(prior, i)).length;
        prior = i;
        while (interval < hidden.length && hidden[interval][1] <= offset)
            interval++;
        if (interval === hidden.length || hidden[interval][0] >= offset + width)
            return true;
    }
    return false;
}
/** Read the rendered text again while the page updates after navigation or an action. */
async function hasRenderedText(page, text) {
    try {
        await page.waitForFunction(containsRenderedText, text, { timeout: STEP_TIMEOUT, polling: 100 });
        return true;
    }
    catch (error) {
        if (error.name === 'TimeoutError')
            return false;
        throw error;
    }
}
function stepLabel(s) {
    if (s.label !== undefined)
        return s.label;
    if ('fill' in s)
        return `在 ${s.fill} 输入「${s.text}」`;
    if ('click' in s)
        return `点击 ${s.click}`;
    if ('press' in s)
        return `在 ${s.press} 按 ${s.key}`;
    if ('expectVisible' in s)
        return `${s.expectVisible} 可见`;
    if ('expectCount' in s)
        return `${s.expectCount} 数量 ${s.min ?? 0}–${s.max ?? '∞'}`;
    if ('expectText' in s)
        return `页面包含「${s.expectText}」`;
    return `视口 ${s.viewport.width}×${s.viewport.height}`;
}
/** Run one step; returns a failure detail, or undefined when it held. */
async function runStep(page, s) {
    try {
        if ('fill' in s)
            await page.locator(s.fill).first().fill(s.text, { timeout: STEP_TIMEOUT });
        else if ('click' in s)
            await page.locator(s.click).first().click({ timeout: STEP_TIMEOUT });
        else if ('press' in s)
            await page.locator(s.press).first().press(s.key, { timeout: STEP_TIMEOUT });
        else if ('expectVisible' in s)
            await page.locator(s.expectVisible).first().waitFor({ state: 'visible', timeout: STEP_TIMEOUT });
        else if ('viewport' in s)
            await page.setViewportSize(s.viewport);
        else if ('expectText' in s) {
            if (!await hasRenderedText(page, s.expectText))
                return '等待 5 秒后，页面仍未显示这段文字';
        }
        else {
            // Counts settle after React re-renders; poll briefly instead of reading once.
            const until = Date.now() + STEP_TIMEOUT;
            let n = await page.locator(s.expectCount).count();
            const ok = (k) => k >= (s.min ?? 0) && k <= (s.max ?? Number.MAX_SAFE_INTEGER);
            while (!ok(n) && Date.now() < until) {
                await page.waitForTimeout(150);
                n = await page.locator(s.expectCount).count();
            }
            if (!ok(n))
                return `实际数量 ${n}`;
        }
        return undefined;
    }
    catch (error) {
        return error.message.split('\n')[0]?.slice(0, 200) ?? 'error';
    }
}
async function launchBrowser() {
    let pw;
    try {
        pw = (await import(__rewriteRelativeImportExtension('playwright-core')));
    }
    catch {
        return { error: 'playwright-core is not installed' };
    }
    const channels = process.platform === 'win32' ? [undefined, 'msedge', 'chrome'] : [undefined, 'chrome', 'msedge'];
    const errors = [];
    for (const channel of channels) {
        try {
            return { browser: await pw.chromium.launch({ ...(channel ? { channel } : {}), headless: true }), channel: channel ?? 'chromium' };
        }
        catch (error) {
            errors.push(`${channel ?? 'chromium'}: ${error.message.split('\n')[0]}`);
        }
    }
    return { error: `no system browser found (${errors.join('; ')})` };
}
/**
 * Load the running app in a fresh, private browser context: it must render,
 * meet the optional expectations and scripted steps, and (by default) raise no
 * console errors. A desktop screenshot (and a phone-sized one) is saved.
 */
export async function runBrowserCheck(url, check, screenshotFile) {
    const started = Date.now();
    const launched = await launchBrowser();
    if ('error' in launched)
        return { name: 'browser', outcome: 'skipped', durationMs: Date.now() - started, tail: '', reason: launched.error };
    const { browser } = launched;
    try {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('console', (m) => {
            if (m.type() !== 'error')
                return;
            // Browsers request /favicon.ico on their own; a project without one is not a broken app.
            if (/\/favicon\.ico(\?|$)/.test(m.location().url))
                return;
            const where = m.location().url;
            consoleErrors.push(where ? `${m.text()} (${new URL(where).pathname})` : m.text());
        });
        let uncaught = 0;
        page.on('pageerror', (e) => { uncaught++; consoleErrors.push(e.message); });
        const target = new URL(check.path ?? '/', url).href;
        await page.goto(target, { waitUntil: 'networkidle', timeout: 30_000 });
        const problems = [];
        if (check.expectSelector !== undefined) {
            try {
                await page.waitForSelector(check.expectSelector, { timeout: 5_000 });
            }
            catch {
                problems.push(`selector not found: ${check.expectSelector}`);
            }
        }
        if (check.expectText !== undefined) {
            if (!await hasRenderedText(page, check.expectText))
                problems.push(`text not visible after 5 s: ${check.expectText}`);
        }
        await mkdir(path.dirname(screenshotFile), { recursive: true });
        await page.screenshot({ path: screenshotFile, fullPage: false });
        const steps = [];
        const planned = check.steps ?? [];
        for (let i = 0; i < planned.length; i++) {
            const s = planned[i];
            const detail = await runStep(page, s);
            steps.push({ label: stepLabel(s), ok: detail === undefined, ...(detail === undefined ? {} : { detail }) });
            // A failed step on a page that threw an uncaught error has already decided
            // the outcome; waiting out every later step only delays the result.
            if (detail !== undefined && uncaught > 0) {
                for (const rest of planned.slice(i + 1))
                    steps.push({ label: stepLabel(rest), ok: false, detail: '未执行：页面运行时已报错' });
                break;
            }
        }
        const failedSteps = steps.filter((s) => !s.ok);
        if (failedSteps.length > 0)
            problems.push(`验收步骤未通过：${failedSteps.map((s) => `${s.label}（${s.detail}）`).slice(0, 3).join('；')}`);
        let mobileScreenshot;
        if (check.mobileShot ?? true) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto(target, { waitUntil: 'networkidle', timeout: 30_000 });
            mobileScreenshot = screenshotFile.replace(/(\.png)?$/, '.mobile.png');
            await page.screenshot({ path: mobileScreenshot, fullPage: false });
        }
        if ((check.failOnConsoleError ?? true) && consoleErrors.length > 0)
            problems.push(`console errors: ${consoleErrors.slice(0, 3).join(' | ')}`);
        await context.close();
        return {
            name: 'browser',
            outcome: problems.length === 0 ? 'passed' : 'failed',
            durationMs: Date.now() - started,
            tail: tailOf(problems.join('\n')),
            screenshot: screenshotFile,
            ...(mobileScreenshot === undefined ? {} : { mobileScreenshot }),
            ...(steps.length === 0 ? {} : { steps }),
            ...(problems.length === 0 ? {} : { reason: problems[0] }),
        };
    }
    catch (error) {
        return { name: 'browser', outcome: 'failed', durationMs: Date.now() - started, tail: '', reason: error.message.split('\n')[0] };
    }
    finally {
        await browser.close().catch(() => { });
    }
}
/** Score for "which candidate did the checks favour": passes minus failures; skips are neutral. */
export function checksScore(results) {
    if (results === undefined)
        return undefined;
    return results.reduce((s, r) => s + (r.outcome === 'passed' ? 1 : r.outcome === 'skipped' ? 0 : -1), 0);
}
