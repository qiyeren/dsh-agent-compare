/** Low-cost, local depth: never animate the page surface or a large blur. */
export const STUDIO = `
.ac-root {
  --ac-wash:color-mix(in srgb,var(--ac-v-brand) 4%,var(--ac-bg));
  --ac-soft-edge:color-mix(in srgb,var(--ac-v-brand) 14%,var(--ac-border));
  --ac-ver-b:#077780;--ac-ver-e:#ae4c22;--ac-ver-f:#a1447b;
  --ac-shadow:0 8px 25px -18px rgba(20,48,109,.32);
  --ac-body-text:var(--ac-reading-ink);
}
.ac-root [data-label=E]{--ac-version:var(--ac-ver-e)}
.ac-root [data-label=F]{--ac-version:var(--ac-ver-f)}
.ac-root.ac-sheet{background:var(--ac-wash);border:1px solid var(--ac-glass-edge)}
.ac-root .ac-head,.ac-root.ac-composer-settings{
  background:radial-gradient(ellipse at 92% -40%,color-mix(in srgb,#6bbdff 16%,transparent),transparent 58%),var(--ac-bg);
  border-color:var(--ac-soft-edge)
}
.ac-root .ac-head{border-bottom:1px solid var(--ac-soft-edge)}
.ac-root .ac-title{font-weight:730;letter-spacing:-.035em}
.ac-root .ac-logo{
  color:white;background:linear-gradient(138deg,#5474ff,#324dd7 78%);
  border:1px solid rgba(33,73,182,.35);box-shadow:inset 0 1px 0 #ffffff68,0 3px 8px #284ab128;
  font:750 13px/1 system-ui;letter-spacing:-.04em;border-radius:10px
}
.ac-root .ac-seg,.ac-root .ac-tabs{background:var(--ac-wash)}
.ac-root .ac-seg button.on:not(:disabled){color:var(--ac-v-ink)}
.ac-root .ac-seg:not(.ac-lensed) button.on,.ac-root .ac-seg.ac-lensed::before{
  background:var(--ac-bg);box-shadow:0 1px 4px #193c8e18,inset 0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 32%,transparent)
}
.ac-root .ac-seg button,.ac-root .ac-btn{font-variant-numeric:tabular-nums}
.ac-root .ac-btn.primary:not(:disabled){font-weight:650}
.ac-root .ac-action-dock,.ac-root .ac-grid>.ac-card:not(.ac-card-excluded),.ac-root.ac-composer-settings{
  box-shadow:0 0 0 1px var(--ac-soft-edge),var(--ac-shadow);border-color:transparent
}
.ac-root .ac-grid>.ac-card.picked{box-shadow:0 0 0 2px var(--ac-version),var(--ac-shadow)}
.ac-root .ac-card-head{
  background:linear-gradient(110deg,color-mix(in srgb,var(--ac-version,var(--ac-brand)) 7%,var(--ac-bg)),var(--ac-bg) 78%)
}
.ac-root .ac-label{font-weight:760}
.ac-root .ac-grid>.ac-card{scroll-margin-block-start:110px}
.ac-root .ac-shotwrap:has(>.ac-empty){min-height:min-content;flex-shrink:0}
.ac-root .ac-shotwrap>.ac-empty{min-height:124px;height:auto}
.ac-root .ac-guide summary,.ac-root .ac-guide-styles>summary{box-sizing:border-box;min-height:30px;padding-block:6px;cursor:pointer}
.ac-root .ac-steps-bar,.ac-root .ac-steps-toggle{min-width:0;max-width:100%;box-sizing:border-box}
.ac-root .ac-steps-count{min-width:0}
.ac-root .ac-card-head .ac-pill{overflow-wrap:anywhere}
.ac-root .ac-card:not(.ac-card-excluded) .ac-label{
  box-shadow:inset 0 1px 1px #ffffff60, inset 0 -2px 2px #11275925,0 3px 6px color-mix(in srgb,var(--ac-version) 22%,transparent)
}
.ac-root .ac-card .ac-elapsed{font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.ac-root .ac-pill.ok{background:color-mix(in srgb,var(--ac-ok) 6%,var(--ac-bg))}
.ac-root .ac-card .ac-reply{background:var(--ac-wash);box-shadow:none;border-radius:12px}
.ac-root .ac-answer{font-size:15px;line-height:1.78;color:var(--ac-body-text)}
.ac-root .ac-answer p{margin:.48em 0 .84em}
.ac-root .ac-answer h2,.ac-root .ac-answer h3{line-height:1.36;letter-spacing:-.015em}
.ac-root .ac-hrow{background:var(--ac-bg);border:1px solid var(--ac-glass-edge);border-radius:14px}
.ac-root .ac-hrow:hover{border-color:var(--ac-v-brand);background:var(--ac-wash)}
.ac-root .ac-budget-summary{overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.ac-root .ac-budget-summary summary{width:fit-content;cursor:pointer;color:var(--ac-reading-soft)}
.ac-root .ac-budget-summary p{margin:4px 0;max-width:80ch}
.ac-root .ac-fail{align-items:flex-start;text-align:start;line-height:1.6;overflow-wrap:anywhere}
.ac-root .ac-fail .ac-retention{color:var(--ac-reading-ink);background:var(--ac-wash);border-radius:9px;padding:8px 10px}
.ac-root .ac-retention:empty{display:none}
.ac-root .ac-original{max-width:100%;min-width:0}
.ac-root .ac-original pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:12rem;overflow:auto}
.ac-root .ac-grid[data-content=pages] .ac-card>.ac-reply,
.ac-root .ac-grid[data-content=replies] .ac-card>.ac-browser{display:none}
.ac-root .ac-grid[data-content=replies] .ac-reply .ac-reply-body{max-height:none;overflow:visible;mask-image:none}
.ac-root .ac-grid[data-content=replies] .ac-reply .ac-reply-more{display:none}
.ac-root .ac-view-controls,.ac-root .ac-view-controls .ac-seg{max-width:100%;flex-wrap:wrap;min-width:0}
.ac-root .ac-view-controls button,.ac-root .ac-essentials button{overflow-wrap:anywhere;white-space:normal;height:auto;min-height:30px;line-height:1.35}
.ac-root .ac-essentials>.ac-seg,.ac-root .ac-budget select{max-width:100%;min-width:0}
.ac-root .ac-mini-pod svg{max-width:11px}
.ac-root .ac-models label{min-width:0;max-width:100%}
.ac-root .ac-models select{min-width:0;max-width:min(240px,68vw)}
.ac-root.ac-composer-settings .ac-more-settings{display:inline-flex;align-self:flex-start;align-items:center;gap:6px;min-height:30px}
.ac-root .ac-advanced-settings[data-open=false]{display:none}
.ac-root .ac-advanced-settings[data-open=false][data-project-blocked=true]{display:contents}
.ac-root .ac-advanced-settings[data-open=false][data-project-blocked=true]>:not(.ac-example-row,.ac-settings-foot){display:none}
.ac-root .ac-settings-head>div>span{overflow-wrap:anywhere}
.ac-root .ac-settings-head b{white-space:normal}
.ac-root .ac-settings-head{flex-wrap:wrap}
.ac-root .ac-settings-head>div{flex:1 1 140px;min-width:0}
.ac-root.ac-composer-settings{gap:8px}
.ac-root.ac-composer-settings>*{flex-shrink:0}
@media(min-height:741px){.ac-root.ac-composer-settings{max-height:calc(100dvh - 19rem);overflow-y:auto;overscroll-behavior-y:contain}}
@media(min-width:901px){
 .ac-root .ac-grid[data-scroll=true]>.ac-card:not(.ac-card-excluded){
  max-height:clamp(330px,61dvh,850px);overflow-y:auto;scrollbar-gutter:stable;scroll-padding-block:62px 12px
 }
 .ac-root .ac-grid[data-scroll=true]>.ac-card>*{flex-shrink:0}
 .ac-root .ac-grid[data-scroll=true] .ac-card-head{position:sticky;top:0;z-index:2}
 .ac-root .ac-grid[data-scroll=true] .ac-answer{max-height:none;overflow:visible}
 .ac-root .ac-grid[data-scroll=true] .ac-result{flex:none;overflow:visible}
}
@media(min-width:1220px){.ac-sheet .ac-grid:is(.count-5,.count-6){grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:900px){.ac-root .ac-grid:is(.count-5,.count-6){grid-template-columns:minmax(0,1fr)}}
.ac-root .ac-version-number{display:none}
.ac-root .ac-settings-head b{font-size:14px}
.ac-root .ac-seg button.on{color:var(--ac-v-ink)}
.ac-root .ac-essentials .ac-seg button{line-height:1.42}
.ac-root .ac-seg button:focus-visible{outline:2px solid var(--ac-v-ink);outline-offset:2px}
.ac-root .ac-essentials .ac-seg:has(.ac-version-full) button{min-width:38px;min-height:34px}
@media(max-width:880px){
 .ac-root .ac-essentials .ac-seg button:has(.ac-version-full)::after{content:none}
 .ac-root .ac-version-full,.ac-root .ac-essentials .ac-mini-pod{display:none}
 .ac-root .ac-version-number{display:inline;font-variant-numeric:tabular-nums;font-size:14px}
}
@media(max-width:600px){
 .ac-root.ac-composer-settings{max-block-size:clamp(6rem,calc(100dvh - 18rem),26rem);padding:10px}
 .ac-root .ac-essentials{gap:6px}
 .ac-root .ac-essentials .ac-mini-pod{display:none}
 .ac-root .ac-essentials>.ac-seg button{padding:2px 8px}
 .ac-root .ac-settings-head>div>span{font-size:11.5px;line-height:1.5}
 .ac-root .ac-answer{max-height:none;overflow:visible}
 .ac-root .ac-view-controls .ac-seg button{flex:1 1 auto}
}
@media(prefers-color-scheme:dark){
 .ac-root{
  --ac-bg:var(--dsw-alias-bg-base,#1b1d22);--ac-l1:var(--dsw-alias-bg-layer-1,#22252b);--ac-l2:var(--dsw-alias-bg-layer-2,#2a2e35);
  --ac-fg:var(--dsw-alias-label-primary,#eceef2);--ac-fg2:var(--dsw-alias-label-secondary,#b4b9c3);--ac-fg3:var(--dsw-alias-label-tertiary,#9ca3af);
  --ac-ver-b:#63d5da;--ac-ver-e:#ffb58c;--ac-ver-f:#ffa1ce;--ac-shadow:0 5px 15px #0002}
}
@media(prefers-reduced-motion:no-preference) and (hover:hover){
 .ac-root .ac-card .ac-label{transition:transform 160ms ease-out}
 .ac-root .ac-card .ac-label:hover{transform:perspective(150px) rotateX(9deg) rotateY(-12deg) translateY(-1px)}
}
@media(min-width:901px) and (min-height:790px){
 .ac-root.ac-composer-settings{padding:16px 18px;gap:10px}
 .ac-root.ac-composer-settings .ac-settings-head b{font-size:15px}
 .ac-root.ac-composer-settings .ac-meta,.ac-root .ac-settings-head>div>span,.ac-root .ac-composer-settings .ac-text-btn{font-size:13px;line-height:1.58}
 .ac-root .ac-essentials .ac-seg button{font-size:13px;padding-inline:12px}
 .ac-root .ac-essentials .ac-seg button:has(.ac-version-full){gap:3px;padding:6px 11px}
 .ac-root .ac-view-controls .ac-seg button{font-size:13px;min-height:32px}
 .ac-root .ac-view-controls .ac-seg{padding:3px}
 .ac-root .ac-card .ac-reply{font-size:14px;line-height:1.7}
 .ac-root .ac-action-dock{font-size:14px}
 .ac-root .ac-card .ac-elapsed{font-size:14px;letter-spacing:.01em}
 .ac-root .ac-card .ac-pill{font-size:13px}
}
@media(forced-colors:active){.ac-root .ac-card,.ac-root .ac-logo,.ac-root .ac-pill{border:1px solid CanvasText}}
@media(max-width:600px){
 .ac-root .ac-salvage{align-items:stretch;flex-direction:column;gap:8px;text-align:start}
 .ac-root .ac-salvage span{flex:auto}
 .ac-root .ac-salvage .ac-btn{white-space:normal;height:auto;min-height:36px}
 .ac-root .ac-hrow:not(.legacy){display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 10px;text-align:start}
 .ac-root .ac-hrow:not(.legacy) .ac-history-dots{grid-area:1/1;align-self:start}
 .ac-root .ac-hrow:not(.legacy)>.ac-hrow-copy{grid-area:1/2;width:100%;min-width:0}
 .ac-root .ac-hrow:not(.legacy)>.ac-pill{grid-area:2/1}
 .ac-root .ac-hrow:not(.legacy)>.ac-meta{grid-area:2/2;justify-self:end;white-space:normal;text-align:end}
}
.ac-root[dir=rtl] .ac-steps-toggle:not(.open) .ac-steps-chevron{transform:scaleX(-1)}
.ac-root[dir=rtl]{text-align:start;letter-spacing:normal}
.ac-root[dir=rtl] :is(.ac-md, .ac-fail, .ac-note, .ac-steps, .ac-history, .ac-bar-text){text-align:start}
.ac-root[dir=rtl] :is(code,pre,kbd,.ac-label,.ac-project-path,.ac-location input,input[type=number],.ac-elapsed,.ac-steps-count time){direction:ltr;unicode-bidi:isolate}
.ac-root[dir=rtl] :is(.ac-project-path,.ac-location input,pre,code){text-align:left}
.ac-root[dir=rtl] :is(.ac-browser,.ac-preview-stage,.ac-shot){direction:ltr}
.ac-root[dir=rtl] :is(.ac-md p,.ac-md li,.ac-original-diagnostic){unicode-bidi:plaintext}
.ac-root[dir=rtl] .ac-md :is(ul,ol){padding-right:1.4em;padding-left:0}
.ac-root .ac-location{overflow-wrap:anywhere;color:var(--ac-reading-soft);font-size:13px}
.ac-root .ac-location input{display:block;padding:8px;width:100%;min-width:0;box-sizing:border-box;border-radius:8px;border:1px solid var(--ac-soft-edge);background:var(--ac-bg);color:var(--ac-fg);margin:6px 0}
.ac-root .ac-location .ac-row{margin-top:8px;flex-wrap:wrap}
`
