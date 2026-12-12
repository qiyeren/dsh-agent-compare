export const TOKENS = `
.ac-root{--ac-v-brand:#4d6bfe;--ac-v-brand-2:#6c88ff;--ac-v-sky:#45b6ff;--ac-v-ice:#a9e8ff;--ac-v-ink:#3b5af2;--ac-v-fill:#4866fa;--ac-v-soft:#eef3ff;--ac-v-accent:#a9e8ff;--ac-v-doing:#ffa51f;--ac-v-ring:#7d90f8;--ac-brand:var(--ac-v-brand);
--ac-fg:color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 82%,#4d6bfe);--ac-fg2:color-mix(in srgb,var(--dsw-alias-label-secondary,#4b5260) 86%,#4d6bfe);--ac-fg3:color-mix(in srgb,var(--dsw-alias-label-secondary,#596475) 84%,#141c3d);
--ac-v-tint:color-mix(in srgb,var(--ac-v-brand) 4%,var(--ac-bg));--ac-v-tint-2:color-mix(in srgb,var(--ac-v-brand) 8%,var(--ac-bg));--ac-p-fill:color-mix(in srgb,var(--ac-v-brand) 12%,var(--ac-bg));--ac-p-fill-hover:color-mix(in srgb,var(--ac-v-brand) 18%,var(--ac-bg));--ac-v-edge:color-mix(in srgb,var(--ac-v-brand) 18%,transparent);
/* Surfaces are flat and sit on the host's own background: one hairline carries the shape. */
--ac-g-panel:var(--ac-bg);--ac-g-bar:var(--ac-bg);--ac-g-card:var(--ac-bg);--ac-g-field:var(--ac-bg);--ac-g-lens:var(--ac-bg);
--ac-g-stroke:none;--ac-g-gloss:none;--ac-g-depth:none;--ac-g-spot:transparent;--ac-g-dust:0;
--ac-v-glass:var(--ac-bg);--ac-v-rim:none;--ac-v-fringe:none;--ac-v-glow:none;
--ac-v-shadow:0 0 0 1px var(--ac-v-edge);--ac-v-lift:0 0 0 1px color-mix(in srgb,var(--ac-v-brand) 34%,transparent);
/* The main action is a line, not a block: a hairline in the ink colour with ink words. */
--ac-p-bg:transparent;--ac-p-shadow:inset 0 0 0 1px var(--ac-v-ink);--ac-p-shadow-hover:inset 0 0 0 1px var(--ac-v-ink);
--ac-v-spring:cubic-bezier(.34,1.56,.64,1);--ac-v-out:cubic-bezier(.22,1,.36,1);--ac-v-expo:cubic-bezier(.16,1,.3,1);--ac-r-lg:16px;--ac-r-md:12px;--ac-r-sm:8px}
.ac-root ::selection{background:color-mix(in srgb,var(--ac-v-brand) 22%,transparent)}
.ac-root,.ac-root *{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--ac-v-brand) 28%,transparent) transparent}
`

export const UI_TOKENS = `
.ac-root {
  --ac-glass-thin:var(--ac-bg);
  --ac-glass-mid:var(--ac-bg);
  --ac-glass-thick:var(--ac-bg);
  --ac-glass-solid:var(--ac-bg);
  --ac-glass-edge:var(--dsw-alias-border-l2,rgba(15,17,21,.12));
  --ac-reading-ink:#23344f;
  --ac-reading-soft:#485970;
  --ac-thick-shadow:0 0 0 1px var(--ac-glass-edge);
  --ac-ver-a:#3b5af2; --ac-ver-b:#1670cc; --ac-ver-c:#6a54f0; --ac-ver-d:#0b7d99;
  --ac-ver-on:#fff;
  --ac-d-press:120ms; --ac-d-small:220ms; --ac-d-panel:360ms; --ac-d-ceremony:620ms; --ac-stagger:40ms;
  --ac-num:750 28px/1 ui-sans-serif,system-ui,sans-serif;
}
.ac-root [data-label="A"] { --ac-version:var(--ac-ver-a) }
.ac-root [data-label="B"] { --ac-version:var(--ac-ver-b) }
.ac-root [data-label="C"] { --ac-version:var(--ac-ver-c) }
.ac-root [data-label="D"] { --ac-version:var(--ac-ver-d) }
/* S is an additional result, not a fifth preset style. Use a neutral theme colour. */
.ac-root [data-label="S"] { --ac-version:var(--ac-reading-soft) }
@media(prefers-color-scheme:dark) {
  .ac-root {
    --ac-glass-edge:rgba(166,191,255,.2); --ac-reading-ink:#e6efff; --ac-reading-soft:#b6c5de;
    --ac-ver-a:#99aeff; --ac-ver-b:#74bdff; --ac-ver-c:#b9a6ff; --ac-ver-d:#69d3e0; --ac-ver-on:#101b32;
  }
}
@media(prefers-reduced-transparency:reduce) {
  .ac-root { --ac-glass-thin:var(--ac-glass-solid); --ac-glass-mid:var(--ac-glass-solid); --ac-glass-thick:var(--ac-glass-solid) }
}
`
