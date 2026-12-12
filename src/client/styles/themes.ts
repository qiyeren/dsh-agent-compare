export const SURFACE_MODES = `/* dark: the same flat surfaces with a blue cast; no light patches, which read as smudges on a dark ground */
@media(prefers-color-scheme:dark){.ac-root{--ac-v-brand:#7089ff;--ac-v-brand-2:#93a5ff;--ac-v-ink:#cdd5ff;--ac-v-doing:#ffb547;--ac-v-ring:#6f83f0;--ac-brand:var(--ac-v-brand);
--ac-fg:var(--dsw-alias-label-primary,#0f1115);--ac-fg2:var(--dsw-alias-label-secondary,#4b5260);--ac-fg3:var(--dsw-alias-label-secondary,#596475);
--ac-g-panel:var(--ac-bg);--ac-g-bar:var(--ac-bg);--ac-g-card:var(--ac-bg);--ac-g-field:var(--ac-bg);--ac-g-lens:var(--ac-bg);
--ac-v-edge:color-mix(in srgb,var(--ac-v-brand) 26%,transparent);
--ac-v-shadow:0 0 0 1px var(--ac-v-edge);--ac-v-lift:0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 44%,transparent);
--ac-p-shadow:inset 0 0 0 1px var(--ac-v-ink);--ac-p-shadow-hover:inset 0 0 0 1px var(--ac-v-ink);
--ac-p-fill:color-mix(in srgb,var(--ac-v-brand) 28%,var(--ac-bg));--ac-p-fill-hover:color-mix(in srgb,var(--ac-v-brand) 36%,var(--ac-bg))}
.ac-sheet{background:var(--ac-bg);border-color:rgba(123,147,255,.16);box-shadow:none}
.ac-card.picked{box-shadow:0 0 0 1.5px var(--ac-v-brand)}
.ac-logo{color:var(--ac-v-ink);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-mode-btn.on{color:var(--ac-v-ink);border-color:var(--ac-v-ink);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-btn,.ac-btn:hover:not(:disabled){background:transparent}
.ac-btn{box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-btn:hover:not(:disabled){background:var(--ac-v-tint);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 44%,transparent)}
.ac-btn.primary,.ac-btn.primary:hover:not(:disabled),.ac-btn.sm.primary,.ac-btn.sm.primary:hover:not(:disabled){background:var(--ac-p-fill);filter:none;box-shadow:var(--ac-p-shadow)}
.ac-btn.primary:hover:not(:disabled){background:var(--ac-p-fill-hover)}
.ac-btn.danger,.ac-btn.danger:hover:not(:disabled){background:transparent;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-err) 36%,transparent)}
.ac-icon-btn:hover{background:var(--ac-v-tint)}
.ac-chip,.ac-chip:hover:not(:disabled):not(.on){background:transparent;box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-chip:hover:not(:disabled):not(.on){background:var(--ac-v-tint)}
.ac-root .ac-chip.on{background:var(--ac-v-tint-2);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-style-slot{box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-seg{background:transparent;box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-seg::before,.ac-seg button.on,.ac-tab.on{box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-tab:hover:not(.on){background:var(--ac-v-tint)}
.ac-root select,.ac-history-controls input,.ac-style-note,.ac-why-note{box-shadow:inset 0 0 0 1px var(--ac-v-edge)}.ac-root select:hover:not(:disabled){box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 50%,transparent)}
.ac-history-issue-filter input{background:transparent;box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-history-issue-filter input::before{background:var(--ac-fg3)}
.ac-history-issue-filter input:checked{background:var(--ac-v-tint-2);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-history-issue-filter input:checked::before{background:var(--ac-v-ink)}
.ac-context-picker input,.ac-row>input[type=checkbox]{box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-context-picker{background:transparent;box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-context-picker li label:hover{background:var(--ac-v-tint)}.ac-context-picker li.on label{background:var(--ac-v-tint-2);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-check{box-shadow:inset 0 0 0 1px var(--ac-v-edge)}
.ac-pill.brand .ac-dot,.ac-pill.brand .ac-spin{color:var(--ac-v-doing)}
}
@media(prefers-reduced-transparency:reduce){.ac-action-dock,.ac-root.ac-composer-settings{backdrop-filter:none;-webkit-backdrop-filter:none}.ac-action-dock,.ac-root.ac-composer-settings,.ac-card,.ac-why,.ac-banner,.ac-copy-space,.ac-review,.ac-hrow{background:var(--ac-bg)}.ac-seg{background:transparent}.ac-ambient{display:none}}
@media(forced-colors:active){.ac-seg::before,.ac-ambient,.ac-burst{display:none}.ac-seg.ac-lensed button.on,.ac-chip.on{forced-color-adjust:none;background:Highlight;color:HighlightText}.ac-card,.ac-inline,.ac-composer-settings,.ac-conversation-run,.ac-action-dock,.ac-why{border:1px solid CanvasText}.ac-root select,.ac-history-issue-filter input,.ac-context-picker input,.ac-row>input[type=checkbox]{appearance:auto;-webkit-appearance:auto;background:Field;box-shadow:none}.ac-history-issue-filter input,.ac-context-picker input,.ac-row>input[type=checkbox]{width:16px;height:16px;border-radius:0}.ac-history-issue-filter input::before,.ac-context-picker input::before,.ac-row>input[type=checkbox]::before{display:none}}
`

export const CANDIDATE_MODES = `@media(prefers-color-scheme:dark){
.ac-steps{background:transparent;box-shadow:inset 0 0 0 1px rgba(123,147,255,.18)}
.ac-step summary:hover,.ac-steps-toggle:hover{background:rgba(112,137,255,.12)}
.ac-step-target{background:transparent;box-shadow:inset 0 0 0 1px rgba(123,147,255,.2)}.ac-step-io pre{background:rgba(0,0,0,.2)}
.ac-step-thinking{border-left-color:rgba(143,162,255,.28)}
.ac-reply{background:transparent;box-shadow:inset 0 0 0 1px rgba(123,147,255,.18)}
.ac-whale-stage{background:transparent}
.ac-whale-holes{fill:#f2f5ff}.ac-whale-glass{fill:rgba(125,149,255,.38)}.ac-whale-line{stroke:#9aaeff}.ac-whale-wave.back{fill:#7d95ff;opacity:.55}
.ac-whale-bubble.think{background:#1e2648;color:var(--ac-fg);box-shadow:0 0 0 1px rgba(143,162,255,.3)}.ac-whale-bubble.think::before,.ac-whale-bubble.think::after{box-shadow:0 0 0 1px rgba(143,162,255,.3)}
.ac-whale-bubble.say{background:transparent;color:var(--ac-v-ink);box-shadow:inset 0 0 0 1px var(--ac-v-ink)}
.ac-live-steps{background:transparent;box-shadow:inset 0 0 0 1px rgba(123,147,255,.2)}.ac-live-steps:hover{background:rgba(112,137,255,.1)}.ac-live-step b{color:var(--ac-v-ink)}
.ac-steps-toggle{background:transparent;box-shadow:inset 0 0 0 1px rgba(143,162,255,.3);color:var(--ac-v-ink)}.ac-steps-toggle .ac-steps-count{color:#cfd5e6}.ac-steps-toggle.open{background:rgba(143,162,255,.14)}.ac-step-dot.text{background:#b9c6ff}
.ac-stale-backend{background:transparent;color:#ffe2a8;box-shadow:inset 0 0 0 1px #8a6420}
.ac-whale-caption{color:var(--ac-fg)}
}
@media(prefers-reduced-motion:reduce){.ac-shimmer{animation:none}.ac-whale-stage :is(.ac-whale-trail,.ac-whale-head,.ac-whale-rise){display:none}}
@media(forced-colors:active){.ac-whale-stage :is(.ac-whale-water,.ac-whale-glass,.ac-whale-holes,.ac-whale-trail,.ac-whale-head){display:none}.ac-whale-line{stroke:CanvasText}}
`
