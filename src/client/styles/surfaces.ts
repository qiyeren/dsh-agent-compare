export const SURFACES = `/* the workspace: flat on the host's own background, shaped by one hairline, so the window reads as part of the page */
.ac-sheet{isolation:isolate;background:var(--ac-bg);border-color:var(--ac-border);border-radius:var(--dsw-radius-panel,16px);box-shadow:none}
/* living light: slow blue fields that drift and merge like liquid, drawn small and scaled up (fx.tsx) */
.ac-ambient{position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;border-radius:inherit;opacity:.5;transition:opacity .8s var(--ac-v-out)}
.ac-head,.ac-run-heading,.ac-bar,.ac-inline-head,.ac-conversation-run-head,.ac-shotbar,.ac-shottools,.ac-history-controls,.ac-history-pages{border-color:transparent}
.ac-head,.ac-inline-head{background:transparent}.ac-run-heading{padding-bottom:8px}.ac-history-controls{padding-bottom:2px}.ac-history-pages{padding-top:4px}
.ac-header-caption{border-left-color:var(--ac-border)}.ac-copy-plan{border-top-color:var(--ac-border)}
/* the action bar: a plain strip with a hairline, readable over a candidate page of any colour */
.ac-action-dock{top:8px;margin:4px 16px 0;border-radius:var(--ac-r-lg);background:var(--ac-bg);box-shadow:var(--ac-v-shadow)}
.ac-action-dock>.ac-bar{position:relative;z-index:1;background:transparent;border-radius:inherit;padding:10px 12px 10px 20px}
.ac-inline .ac-action-dock{position:relative;top:0;margin:8px 12px 0}.ac-conversation-run .ac-action-dock{position:sticky;top:6px}
/* surfaces in the conversation: flat, one hairline, no glow */
.ac-inline,.ac-conversation-run,.ac-composer-settings{position:relative;isolation:isolate;border-color:transparent;border-radius:var(--ac-r-lg);background:var(--ac-bg);box-shadow:var(--ac-v-shadow)}
/* the A|B settings sit in the composer's own column, as wide as DSH's input card, instead of spanning the whole dock; outside DSH the variables are absent and the panel keeps its container's width */
.ac-composer-settings{box-sizing:border-box;width:calc(100% - 2 * var(--dsh-composer-side-clearance,0px));max-width:var(--dsh-composer-card-max-width,100%);margin-inline:auto;border-radius:var(--dsw-radius-panel,var(--ac-r-lg))}
/* a running comparison: two thin comets race around the edge at an even speed, whatever the shape */
.ac-run-ring{position:absolute;inset:0;width:100%;height:100%;z-index:5;pointer-events:none;overflow:visible;display:none}
:is(.ac-inline:not(.ac-conversation-run .ac-inline)[data-state=running],.ac-conversation-run:has(.ac-inline[data-state=running]),.ac-sheet .ac-action-dock:has(>.ac-bar.running))>.ac-run-ring{display:block}
.ac-run-ring rect{x:1.5px;y:1.5px;width:calc(100% - 3px);height:calc(100% - 3px);fill:none;stroke-linecap:round}
.ac-run-ring .track{stroke:color-mix(in srgb,var(--ac-v-brand) 20%,transparent);stroke-width:1}
.ac-run-ring .t1{stroke-width:1.5;stroke-dasharray:20 30;opacity:.3}.ac-run-ring .t2{stroke-width:1.5;stroke-dasharray:10 40;opacity:.55}.ac-run-ring .t3{stroke-width:1.5;stroke-dasharray:5 45}
.ac-run-ring .head{stroke:var(--ac-v-ink);stroke-width:2;stroke-dasharray:.8 49.2}
/* Plain offsets and staggered starts: older Chromium (the desktop app's) drops a calc() of custom properties here and the comets freeze. */
.ac-run-ring :is(.t1,.t2,.t3,.head){animation:ac-ring-run 3s linear infinite}
.ac-run-ring .t2{animation-delay:-.3s}.ac-run-ring .t3{animation-delay:-.48s}.ac-run-ring .head{animation-delay:-.636s}
@keyframes ac-ring-run{from{stroke-dashoffset:0}to{stroke-dashoffset:-100}}
@media(prefers-reduced-motion:reduce){.ac-run-ring :is(.t1,.t2,.t3,.head){display:none}.ac-run-ring .track{stroke:rgba(77,107,254,.6);stroke-width:2}}
@media(forced-colors:active){.ac-run-ring{display:none!important}}
/* versions: flat cards, one hairline; the pick is a firmer line in the brand colour and nothing else */
.ac-grid{align-items:stretch}
.ac-card{position:relative;isolation:isolate;border-color:transparent;border-radius:var(--ac-r-lg);background:var(--ac-bg);box-shadow:var(--ac-v-shadow);transition:box-shadow .2s var(--ac-v-out)}
.ac-card-head{border-bottom-color:transparent;background:transparent}.ac-card-evidence{border-top-color:var(--ac-border);margin-top:auto}
.ac-card.picked{box-shadow:0 0 0 1.5px var(--ac-v-brand)}
.ac-card.ac-revealing::after{content:"";position:absolute;inset:0;z-index:5;pointer-events:none;border-radius:inherit;background:linear-gradient(105deg,transparent 30%,color-mix(in srgb,var(--ac-v-brand) 10%,transparent) 48%,transparent 66%);transform:translateX(-110%);animation:ac-v-reveal 1s var(--ac-v-expo) forwards}
@keyframes ac-v-reveal{to{transform:translateX(110%)}}
.ac-grid>.ac-card{animation:ac-v-rise .5s var(--ac-v-expo) both}.ac-grid>.ac-card:nth-child(2){animation-delay:60ms}.ac-grid>.ac-card:nth-child(3){animation-delay:120ms}.ac-grid>.ac-card:nth-child(4){animation-delay:180ms}
@keyframes ac-v-rise{from{opacity:0;transform:translateY(10px)}}
.ac-preview-stage,.ac-browser,.ac-shot,.ac-shotwrap{background:var(--ac-l1)}
.ac-preview-stage{box-shadow:none}
.ac-preview-surface{border-radius:12px;box-shadow:0 0 0 1px var(--ac-border)}
.ac-banner,.ac-copy-space,.ac-review{border-color:transparent;border-radius:var(--ac-r-md);background:var(--ac-bg);box-shadow:var(--ac-v-shadow)}
.ac-banner.warn,.ac-banner.err,.ac-error,.ac-feedback,.ac-verdict.ok,.ac-verdict.bad,.ac-pill.ok,.ac-pill.err,.ac-pill.warn{background:transparent;border-color:transparent}
.ac-banner.warn{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-warn) 34%,transparent),inset 3px 0 0 color-mix(in srgb,var(--ac-warn) 60%,transparent)}
.ac-banner.err,.ac-error,.ac-feedback{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 30%,transparent),inset 3px 0 0 color-mix(in srgb,var(--ac-err) 60%,transparent)}
.ac-verdict.ok{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-ok) 30%,transparent)}.ac-verdict.bad{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 30%,transparent)}
.ac-pill.ok{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-ok) 30%,transparent)}.ac-pill.err{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 30%,transparent)}.ac-pill.warn{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-warn) 34%,transparent)}
.ac-review{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 40%,transparent)}
.ac-hrow{position:relative;border-color:transparent;border-radius:var(--ac-r-md);background:var(--ac-bg);box-shadow:var(--ac-v-shadow);transition:box-shadow .2s var(--ac-v-out)}
.ac-hrow:not(.legacy):hover{box-shadow:var(--ac-v-lift)}
.ac-history>.ac-hrow{animation:ac-v-rise .4s var(--ac-v-expo) both}.ac-history>.ac-hrow:nth-of-type(2){animation-delay:40ms}.ac-history>.ac-hrow:nth-of-type(3){animation-delay:80ms}.ac-history>.ac-hrow:nth-of-type(4){animation-delay:120ms}.ac-history>.ac-hrow:nth-of-type(5){animation-delay:160ms}
/* the mark and the version letters: flat fills, no gloss */
.ac-logo{position:relative;color:var(--ac-v-ink);border-radius:8px;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-label{position:relative;overflow:hidden;color:#fff;border-radius:8px;background:#4866fa}
[data-label=B] .ac-label{background:#1a6fd8}[data-label=C] .ac-label{background:#2340b8}[data-label=D] .ac-label{background:#0a6aa8}
/* controls: a hairline and ink words; the main action is the same line, drawn firmer */
.ac-btn{border-radius:var(--ac-r-sm);border-color:transparent;background:transparent;color:var(--ac-v-ink);font-weight:500;box-shadow:inset 0 0 0 1px var(--ac-v-edge);transition:transform .16s var(--ac-v-spring),background .16s,box-shadow .2s}
.ac-btn:hover:not(:disabled){background:var(--ac-v-tint);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 34%,transparent)}
.ac-btn:active:not(:disabled){transform:scale(.97)}
.ac-btn.primary{background:var(--ac-p-fill);color:var(--ac-v-ink);font-weight:600;box-shadow:var(--ac-p-shadow)}
.ac-btn.primary:hover:not(:disabled){background:var(--ac-p-fill-hover);box-shadow:var(--ac-p-shadow-hover)}
.ac-btn.sm.primary,.ac-btn.sm.primary:hover:not(:disabled){box-shadow:var(--ac-p-shadow)}
.ac-btn.danger,.ac-btn.danger:hover:not(:disabled){background:transparent;color:var(--ac-err);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 30%,transparent)}
.ac-btn.danger:hover:not(:disabled){background:color-mix(in srgb,var(--ac-err) 6%,var(--ac-bg))}
.ac-text-btn{color:var(--ac-v-ink);font-weight:500;border-radius:8px}.ac-text-btn:hover{background:var(--ac-v-tint-2)}.ac-link{color:var(--ac-v-ink)}
.ac-run-heading>.ac-text-btn{padding:4px 12px 4px 10px;border-radius:var(--ac-r-sm);background:transparent;box-shadow:inset 0 0 0 1px var(--ac-v-edge)}.ac-run-heading>.ac-text-btn:hover{background:var(--ac-v-tint)}
.ac-icon-btn{border-radius:var(--ac-r-sm)}.ac-icon-btn:hover{background:var(--ac-v-tint);color:var(--ac-v-ink)}
.ac-chip{border-color:transparent;background:transparent;color:var(--ac-fg);box-shadow:inset 0 0 0 1px var(--ac-border);transition:transform .16s var(--ac-v-spring),background .16s,color .16s}
.ac-chip:hover:not(:disabled):not(.on){background:var(--ac-v-tint);color:var(--ac-fg)}.ac-chip.on:hover:not(:disabled){background:var(--ac-v-tint-2)}.ac-chip:active:not(:disabled){transform:scale(.96)}.ac-chip:disabled{opacity:.55;cursor:default}
.ac-root .ac-chip.on,.ac-root .ac-pill.ac-picked,.ac-style-badge,.ac-guide-steps li:before{background:var(--ac-v-tint-2);color:var(--ac-v-ink);font-weight:600;box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-chip.on{animation:ac-v-pop .36s var(--ac-v-spring)}
/* segmented controls: a hairline track, and a lens that slides to the choice */
.ac-seg{position:relative;isolation:isolate;background:transparent;border-radius:999px;padding:3px;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-seg button{position:relative;z-index:1;border-radius:999px;color:var(--ac-fg2);font-weight:400;transition:color .22s var(--ac-v-out),transform .2s var(--ac-v-spring)}
/* a hidden bold copy of the label holds the width, so choosing an option never shifts its neighbours */
.ac-seg button,.ac-tab{display:inline-flex;flex-direction:column;align-items:center;justify-content:center}
.ac-seg button::after,.ac-tab::after{content:attr(data-text);height:0;overflow:hidden;visibility:hidden;font-weight:600;pointer-events:none}
.ac-seg button:hover:not(:disabled):not(.on){color:var(--ac-fg)}.ac-seg button:active:not(:disabled){transform:scale(.96)}
.ac-seg button.on{background:var(--ac-bg);color:var(--ac-v-ink);font-weight:600;box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-seg.ac-lensed button.on{background:transparent;box-shadow:none}
.ac-seg::before{content:"";position:absolute;z-index:0;left:0;top:0;width:var(--ac-lens-w,0);height:var(--ac-lens-h,0);transform:translate(var(--ac-lens-x,0),var(--ac-lens-y,0));border-radius:999px;opacity:0;pointer-events:none;background:var(--ac-bg);box-shadow:inset 0 0 0 1px var(--ac-v-ink);transition:transform .46s var(--ac-v-spring),width .46s var(--ac-v-spring),height .3s var(--ac-v-out),opacity .2s}
.ac-seg.ac-lensed::before{opacity:1}.ac-seg.ac-lens-snap::before{transition:none}.ac-seg:has(>button:disabled)::before{opacity:.6}
@keyframes ac-v-pop{0%{transform:scale(.94)}60%{transform:scale(1.04)}}
.ac-tab{border-radius:999px;color:var(--ac-fg2);transition:background .16s,color .16s}.ac-tab:hover:not(.on){background:var(--ac-v-tint);color:var(--ac-fg)}
.ac-tab.on{background:var(--ac-bg);color:var(--ac-v-ink);font-weight:600;box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
/* fields: flat with a hairline; selects share one chevron */
.ac-root select option{background-color:Field;color:FieldText}
.ac-root select{appearance:none;-webkit-appearance:none;padding-right:26px;cursor:pointer;border-color:transparent;border-radius:var(--ac-r-sm);background:linear-gradient(45deg,transparent 44%,var(--ac-fg2) 56%) calc(100% - 13.5px) 54%/4.5px 4.5px no-repeat,linear-gradient(135deg,var(--ac-fg2) 44%,transparent 56%) calc(100% - 9px) 54%/4.5px 4.5px no-repeat,var(--ac-bg);box-shadow:inset 0 0 0 1px var(--ac-border-strong);transition:box-shadow .16s}
.ac-root select:hover:not(:disabled){box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 40%,transparent)}
.ac-root select:disabled{opacity:.6;cursor:default}
.ac-history-controls input{border-color:transparent;border-radius:var(--ac-r-sm);background:var(--ac-bg);box-shadow:inset 0 0 0 1px var(--ac-border-strong)}
/* a switch: a hairline track and a plain knob */
.ac-history-issue-filter{gap:10px;cursor:pointer;color:var(--ac-fg)}
.ac-history-issue-filter input{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:38px;height:22px;margin:0;border-radius:999px;cursor:pointer;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border-strong);transition:background .25s var(--ac-v-out),box-shadow .25s var(--ac-v-out)}
.ac-history-issue-filter input::before{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:999px;background:var(--ac-fg3);transition:transform .36s var(--ac-v-spring),width .18s var(--ac-v-out),background .25s var(--ac-v-out)}
.ac-history-issue-filter input:checked{background:var(--ac-v-tint-2);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-history-issue-filter input:checked::before{transform:translateX(16px);background:var(--ac-v-ink)}
.ac-history-issue-filter input:active:not(:disabled)::before{width:20px}.ac-history-issue-filter input:checked:active:not(:disabled)::before{transform:translateX(12px)}
/* ticks */
.ac-context-picker input,.ac-row>input[type=checkbox]{appearance:none;-webkit-appearance:none;display:inline-grid;place-content:center;flex:none;width:18px;height:18px;margin:1px 0 0;border-radius:6px;cursor:pointer;background:var(--ac-bg);box-shadow:inset 0 0 0 1px var(--ac-border-strong);transition:background .16s,box-shadow .16s,transform .16s var(--ac-v-spring)}
.ac-context-picker input::before,.ac-row>input[type=checkbox]::before{content:"";width:10px;height:6px;margin-top:-2px;border-left:2px solid var(--ac-v-ink);border-bottom:2px solid var(--ac-v-ink);transform:rotate(-45deg) scale(0);transition:transform .24s var(--ac-v-spring)}
.ac-context-picker input:checked,.ac-row>input[type=checkbox]:checked{background:var(--ac-v-tint-2);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-context-picker input:checked::before,.ac-row>input[type=checkbox]:checked::before{transform:rotate(-45deg) scale(1)}
.ac-context-picker input:active,.ac-row>input[type=checkbox]:active{transform:scale(.9)}
/* the mode button lives in the host's composer, outside the plugin root, so it carries its own colours */
.ac-mode-btn{border-radius:999px;transition:transform .2s var(--ac-v-spring),box-shadow .2s}
.ac-mode-btn.on{background:transparent;color:var(--ac-v-ink);border-color:var(--ac-v-ink);box-shadow:inset 0 0 0 1px var(--ac-v-ink);animation:ac-v-pop .38s var(--ac-v-spring)}
/* status: work in progress is warm, done is calm; the live step is a line that fades, which the compositor can do without repainting */
.ac-pill{border-radius:999px}
.ac-pill.brand{background:transparent;color:var(--ac-fg);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-doing) 60%,transparent)}
.ac-pill.brand .ac-dot,.ac-pill.brand .ac-spin{color:#c46f00}
.ac-pill.ok{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-ok) 30%,transparent)}
.ac-pill.ac-picked{flex:none}
.ac-track{gap:5px}.ac-track i{height:4px;border-radius:999px;background:color-mix(in srgb,var(--ac-v-brand) 12%,var(--ac-l2))}
.ac-track i.done{background:var(--ac-v-brand)}
.ac-track i.now{background:var(--ac-v-brand);animation:ac-pulse 1.4s ease-in-out infinite}
.ac-skel i{background:color-mix(in srgb,var(--ac-v-brand) 8%,var(--ac-l2));animation:ac-pulse 1.4s ease-in-out infinite}
.ac-check{border-color:transparent;border-radius:999px;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border)}.ac-check.passed{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-ok) 30%,transparent)}.ac-check.failed,.ac-check.timeout{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 30%,transparent)}
.ac-fail{border-radius:var(--ac-r-md);background:transparent;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 26%,transparent),inset 3px 0 0 color-mix(in srgb,var(--ac-err) 55%,transparent)}
.ac-fail.interrupted{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-warn) 30%,transparent),inset 3px 0 0 color-mix(in srgb,var(--ac-warn) 55%,transparent)}
.ac-salvage{border-color:var(--ac-border);border-radius:var(--ac-r-sm)}
.ac-guide-steps li:before{border-radius:8px;font-weight:700}
.ac-case{border:0;border-radius:var(--ac-r-md);background:transparent;box-shadow:var(--ac-v-shadow)}
:is(.ac-btn,.ac-chip,.ac-icon-btn,.ac-tab,.ac-seg button,.ac-text-btn,.ac-mode-btn):focus-visible{outline:2px solid var(--ac-v-brand,#4d6bfe);outline-offset:2px}
.ac-history-issue-filter input:focus-visible,.ac-context-picker input:focus-visible,.ac-row>input[type=checkbox]:focus-visible{outline:2px solid var(--ac-v-ink);outline-offset:3px}
/* how a comparison is tied to the main conversation */
.ac-link-strip{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:12px 20px 0;font-size:12px;color:var(--ac-fg2)}
.ac-inline .ac-link-strip{margin:10px 12px 0}
.ac-link-item{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;max-width:100%}.ac-link-item>summary{cursor:pointer;display:inline-flex;align-items:center;gap:6px}.ac-link-item.ok{color:var(--ac-fg)}
.ac-link-dot{width:8px;height:8px;border-radius:50%;background:var(--ac-l2);flex:none}.ac-link-dot.in{background:var(--ac-v-brand)}.ac-link-dot.ok{background:var(--ac-ok)}.ac-link-dot.wait{background:var(--ac-v-doing);animation:ac-pulse 1.6s ease-in-out infinite}
.ac-context-text{max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0;padding:10px 12px;border-radius:var(--ac-r-sm);background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border);font:12px/1.6 var(--dsw-font-family,inherit);color:var(--ac-fg)}
/* main-conversation context in the settings */
.ac-context{display:flex;flex-direction:column;gap:6px}
.ac-context-label{font-size:12px;font-weight:600;color:var(--ac-fg)}
.ac-context .ac-seg button{font-size:12px;height:28px;padding:0 12px}
.ac-context-summary{font-size:12px;color:var(--ac-fg2)}.ac-context-summary>details,.ac-context-reserved{margin-top:4px}.ac-context-reserved{visibility:hidden;font-weight:600}.ac-context-summary summary{cursor:pointer;color:var(--ac-v-ink);font-weight:600}
.ac-context-picker{border-radius:var(--ac-r-sm);background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border);padding:8px 10px;max-height:260px;overflow:auto}
.ac-context-picker ul{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.ac-context-picker li label{display:flex;align-items:flex-start;gap:8px;padding:7px 8px;border-radius:8px;cursor:pointer;transition:background .16s}
.ac-context-picker li label:hover{background:var(--ac-v-tint)}.ac-context-picker li.on label{background:var(--ac-v-tint-2);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-context-role{flex:none;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;background:transparent;color:var(--ac-fg2);box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-context-role.user{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 30%,transparent)}.ac-context-role.note{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-accent) 70%,transparent)}.ac-context-role.assistant{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-sky) 40%,transparent)}
.ac-context-preview{flex:1;min-width:0;font-size:12px;line-height:1.5;color:var(--ac-fg);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.ac-rerun{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}
.ac-result{display:flex;flex-direction:column;gap:8px;padding:12px 14px;min-height:150px;max-height:560px;flex:1}
/* a result read as content sizes to what it holds; cards in a row still share one height */
.ac-card:has(>.ac-result){min-height:0}
.ac-result-head{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}
.ac-result-head>.ac-copy{margin-left:auto}
.ac-grid:has(.ac-result){align-items:stretch}
.ac-answer{flex:1;overflow:auto;overflow-wrap:anywhere;font-size:14px;line-height:1.7;color:var(--ac-fg);background:transparent;border-radius:var(--ac-r-sm);padding:12px 16px;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-md>:first-child{margin-top:0}.ac-md>:last-child{margin-bottom:0}
.ac-md p{margin:0 0 .7em}
.ac-md :is(h3,h4,h5,h6){margin:1em 0 .4em;line-height:1.35;color:var(--ac-fg);font-weight:700}
.ac-md h3{font-size:16px}.ac-md h4{font-size:15px}.ac-md :is(h5,h6){font-size:14px}
.ac-md :is(ul,ol){margin:0 0 .7em;padding-left:1.4em}.ac-md li{margin:.2em 0}.ac-md li>p{margin:0}.ac-md li>:is(ul,ol){margin:.2em 0 0}
.ac-md li::marker{color:var(--ac-v-ink)}
.ac-md code{font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:color-mix(in srgb,var(--ac-fg) 6%,transparent);border-radius:5px;padding:1px 5px}
.ac-md blockquote{margin:0 0 .7em;padding:2px 0 2px 12px;border-left:2px solid color-mix(in srgb,var(--ac-v-brand) 45%,transparent);color:var(--ac-fg2)}
.ac-md hr{border:0;border-top:1px solid color-mix(in srgb,var(--ac-fg) 14%,transparent);margin:1em 0}
.ac-md a{color:var(--ac-v-ink);text-decoration:underline;text-underline-offset:2px}
.ac-md-code{margin:0 0 .8em;border-radius:var(--ac-r-sm);overflow:hidden;background:var(--ac-l1);box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-md-code-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 4px 2px 12px;font-size:11.5px;color:var(--ac-fg2);border-bottom:1px solid var(--ac-border)}
.ac-md-code pre{margin:0;padding:10px 12px;overflow:auto;white-space:pre;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.ac-md-code pre code{background:none;padding:0;border-radius:0}
.ac-md-table{overflow:auto;margin:0 0 .8em;border-radius:var(--ac-r-sm);background:var(--ac-bg);box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-md table{border-collapse:collapse;width:100%;font-size:13px;line-height:1.5}
.ac-md :is(th,td){padding:6px 10px;border-bottom:1px solid color-mix(in srgb,var(--ac-fg) 10%,transparent);text-align:left;vertical-align:top}
.ac-md th{font-weight:600;background:color-mix(in srgb,var(--ac-v-brand) 5%,var(--ac-bg))}.ac-md tr:last-child td{border-bottom:0}
.ac-md-table:focus-visible,.ac-md-code pre:focus-visible,.ac-answer:focus-visible{outline:2px solid var(--ac-v-brand);outline-offset:2px}
.ac-copy.done{color:var(--ac-ok)}
.ac-style-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.ac-style-row-label{font-size:12px;color:var(--ac-fg2);font-weight:600;margin-right:2px}
.ac-style-slot{display:inline-flex;align-items:center;gap:4px;padding:2px;border-radius:999px;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-style-slot select,.ac-style-note{height:28px;border:0;border-radius:999px;color:var(--ac-fg);font:inherit;font-size:12px;padding:0 10px}.ac-style-slot select{padding-right:26px}.ac-style-note,.ac-why-note{background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border-strong)}
.ac-style-slot select:focus-visible,.ac-style-note:focus-visible{outline:2px solid var(--ac-v-brand);outline-offset:1px}
.ac-style-note{min-width:180px;max-width:min(320px,70vw)}
.ac-style-badge{display:inline-flex;align-items:center;justify-content:center;flex:none;width:22px;height:22px;border-radius:999px;font-size:11px}
.ac-composer-settings .ac-models{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.ac-composer-settings .ac-models label{display:inline-flex;flex-direction:row;align-items:center;gap:4px;padding:2px;border-radius:999px;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-composer-settings .ac-models select{width:auto;min-width:150px;max-width:240px;height:28px;border-radius:999px;font-size:12px}
.ac-settings-facts{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 14px}
.ac-usage-hint{color:var(--ac-warn);font-weight:600}
.ac-style-habit{color:var(--ac-v-ink);font-weight:600}
.ac-exclude{font-size:12px}
.ac-grid.count-1{grid-template-columns:minmax(0,1fr)}
.ac-sheet .ac-grid.count-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.ac-grid>.ac-card-excluded{grid-column:1/-1;order:9;min-height:0;padding:8px 12px;opacity:.9;animation:none}
.ac-card-excluded .ac-label{width:22px;height:22px;font-size:12px}
@media(max-width:900px){.ac-sheet .ac-grid.count-3{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
@media(max-width:600px){.ac-sheet .ac-grid.count-3,.ac-grid.count-4{grid-template-columns:minmax(0,1fr)}.ac-style-note{min-width:0;flex:1}}
.ac-path-chip{display:block;width:fit-content;max-width:100%;margin:4px 0;padding:3px 8px;border-radius:8px;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border);font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--ac-fg);overflow-wrap:anywhere}
.ac-files{display:grid;grid-template-columns:minmax(120px,34%) 1fr;gap:10px;min-height:0;flex:1}
.ac-file-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;overflow:auto;max-height:420px}
.ac-file{all:unset;box-sizing:border-box;display:block;width:100%;padding:6px 9px;border-radius:8px;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--ac-fg);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ac-file:hover{background:var(--ac-v-tint)}.ac-file.on{background:var(--ac-v-tint-2);box-shadow:inset 2px 0 0 var(--ac-v-brand);color:var(--ac-v-ink);font-weight:600}
.ac-file:focus-visible{outline:2px solid var(--ac-v-brand);outline-offset:1px}
.ac-file-view{min-width:0;overflow:auto;max-height:420px}
.ac-file-text{margin:0;white-space:pre;overflow:auto;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:transparent;border-radius:var(--ac-r-sm);padding:10px 12px;color:var(--ac-fg);box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-project-notes{display:flex;flex-direction:column;gap:6px}
.ac-info{margin:0;font-size:12.5px;line-height:1.55;color:var(--ac-fg);background:transparent;border-radius:var(--ac-r-sm);padding:8px 12px;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-enable-git{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;font-size:12.5px;color:var(--ac-fg2);padding:0 4px}
.ac-enable-git>.ac-text-btn{flex:none;font-size:12.5px}
.ac-enable-git>p{flex-basis:100%}
.ac-enable-git.confirm{flex-direction:column;align-items:stretch;gap:8px;padding:10px 12px;border-radius:var(--ac-r-sm);background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-enable-git p{margin:0;color:var(--ac-fg);line-height:1.55}
@media(max-width:600px){.ac-files{grid-template-columns:1fr}.ac-file-list{max-height:140px}}
/* an HTML file is shown as a page, its source one click away */
.ac-files:has(.ac-file-page){grid-template-columns:minmax(96px,24%) 1fr}
.ac-file-view:has(.ac-file-page){max-height:none;overflow:visible}
.ac-file-mode{display:inline-flex;gap:2px;margin:0 0 6px;padding:2px;border-radius:999px;background:transparent;box-shadow:inset 0 0 0 1px var(--ac-border)}
.ac-file-mode button{height:24px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:var(--ac-fg2);font:inherit;font-size:12px;cursor:pointer}
.ac-file-mode button.on{background:var(--ac-v-tint-2);color:var(--ac-v-ink);font-weight:600;box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-file-page{display:block;width:100%;height:420px;border:0;border-radius:var(--ac-r-sm);background:#fff;box-shadow:0 0 0 1px var(--ac-border)}
.ac-combos{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.ac-combo{display:inline-flex;align-items:baseline;gap:5px}.ac-combo small{font-size:11px;font-weight:500;color:var(--ac-fg2)}.ac-combo.on small{color:var(--ac-v-ink)}
.ac-empty{gap:14px}
/* the pick lands: a ring and sparks of light */
.ac-burst{position:absolute;width:0;height:0;z-index:40;pointer-events:none}
.ac-burst i{position:absolute;left:0;top:0;border-radius:50%}
.ac-burst b{position:absolute;left:0;top:0;width:46px;height:46px;border-radius:50%;border:1.5px solid var(--ac-v-sky)}
/* why the pick won */
.ac-why{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:12px 20px 0;padding:10px 14px;border-radius:var(--ac-r-lg);background:var(--ac-bg);box-shadow:var(--ac-v-shadow)}
.ac-inline .ac-why{margin:10px 12px 0}
.ac-why-q{font-weight:700;font-size:13px;color:var(--ac-fg)}
.ac-why-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.ac-why-note{height:28px;min-width:200px;max-width:min(320px,100%);border:0;border-radius:999px;padding:0 12px;color:var(--ac-fg);font:inherit;font-size:12px}
.ac-why-note:focus-visible{outline:2px solid var(--ac-v-brand);outline-offset:1px}
.ac-hrow-why{color:var(--ac-v-ink);font-weight:600}.ac-hrow-orphan{color:var(--ac-warn)}.ac-why>.ac-meta{flex-basis:100%}.ac-why.said>.ac-meta{color:var(--ac-v-ink)}
@media(max-width:600px){.ac-why{margin:10px 12px 0}.ac-why-note{min-width:0;flex:1 1 160px}.ac-why-link{display:none}}
@media(max-width:600px){.ac-sheet{border-radius:22px 22px 0 0}.ac-action-dock{margin:4px 10px 0;border-radius:20px}.ac-action-dock>.ac-bar{padding:10px 12px}}
`

export const UI_SURFACES = `
.ac-root .ac-card { background-color:var(--ac-glass-mid) }
.ac-root :is(.ac-reply,.ac-steps,.ac-patch,.ac-guide-steps>li,.ac-approve) {
  background:var(--ac-glass-thick); color:var(--ac-reading-ink); box-shadow:var(--ac-thick-shadow);
}
/* Candidate badges keep the reviewed palette as a flat fill, so the letters stay legible in both appearances. */
.ac-root .ac-card .ac-label {
  display:inline-grid; place-items:center; box-sizing:border-box; width:32px; height:32px; min-width:32px;
  border-radius:10px; color:var(--ac-ver-on); background:var(--ac-version,var(--ac-ver-a));
  box-shadow:none;
}
.ac-root button:enabled:active { transform:scale(.96) }
@media(prefers-color-scheme:dark) {
  .ac-root .ac-sheet { background:var(--ac-bg) }
}
@media(prefers-reduced-transparency:reduce) {
  .ac-root :is(.ac-card,.ac-tabs,.ac-seg,.ac-compare-tools,.ac-action-dock,.ac-steps,.ac-patch,.ac-reply) {
    background:var(--ac-glass-solid); backdrop-filter:none; -webkit-backdrop-filter:none;
  }
}
@media(prefers-reduced-motion:reduce) { .ac-root button:enabled:active { transform:none } }
@media(forced-colors:active) {
  .ac-root :is(.ac-card,.ac-tabs,.ac-seg,.ac-compare-tools,.ac-action-dock,.ac-steps,.ac-patch,.ac-reply,.ac-label) {
    background:Canvas; color:CanvasText; box-shadow:none; border:1px solid CanvasText;
    backdrop-filter:none; -webkit-backdrop-filter:none;
  }
}
`
