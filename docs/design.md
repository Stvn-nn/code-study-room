# Design system

These are all the colors, sizes, fonts and timings the app may use. `client/src/styles/theme.css` holds the same block, and `npm run lint` fails when the two differ or when a component invents a value of its own. To add or change a value, edit both places together.

```css
:root {
  --surface: #FFFFFF;
  --surface-muted: #F5F8FA;
  --surface-selected: #EAF4FF;
  --ink: #102033;
  --ink-muted: #526478;
  --line: #DCE5EB;
  --control-line: #697D90;
  --accent: #007AFF;
  --primary: #0071E3;
  --primary-hover: #0066CC;
  --primary-pressed: #005BB8;
  --on-primary: #FFFFFF;
  --link: #0066CC;
  --focus: var(--primary);
  --presence: #007A4B;
  --success: var(--presence);
  --issue: #A13C27;
  --danger: #AF3337;
  --danger-hover: #90292C;
  --diff-add: #E4F6EE;
  --diff-remove: #FCEDE8;
  --scrim: rgb(16 32 51 / 40%);
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  --caption: 500 0.8125rem/1.4 var(--sans);
  --body: 400 1rem/1.5 var(--sans);
  --label: 600 0.9375rem/1.4 var(--sans);
  --section: 600 1.25rem/1.3 var(--sans);
  --title: 700 2rem/1.15 var(--sans);
  --display: 700 clamp(3rem, 8vw, 7rem)/1 var(--sans);
  --lead: 400 clamp(1.25rem, 2.75vw, 2.5rem)/1.3 var(--sans);
  --tight: -0.03em;
  --code: 400 0.9375rem/1.6 var(--mono);
  --s0: 0;
  --s1: 4px;
  --s2: 8px;
  --s3: 12px;
  --s4: 16px;
  --s5: 20px;
  --s6: 24px;
  --s8: 32px;
  --s10: 40px;
  --s12: 48px;
  --s16: 64px;
  --radius-field: 12px;
  --radius-panel: 22px;
  --radius-pill: 999px;
  --hairline: 1px;
  --ring: 2px;
  --hit: 44px;
  --rail: 18rem;
  --sidebar: 23rem;
  --measure: 68ch;
  --lift: 0 3px 10px rgb(16 32 51 / 12%);
  --float: 0 20px 70px rgb(16 32 51 / 20%);
  --menu: 0 8px 28px rgb(16 32 51 / 16%);
  --glow: 0 0 10px rgb(0 122 255 / 32%);
  --quick: 120ms;
  --settle: 180ms;
  --ease: cubic-bezier(.2, .7, .2, 1);
  --press: scale(.98);
}
```

- No extra authored colors, fonts, spacing, radii, shadows or timing literals in components, inline styles, SVGs or utility classes. Allow currentColor, transparent, inheritance, zero, intrinsic sizing, fluid layout math, measured geometry and structural breakpoints at 48rem and 72rem. Allow native forced colors and third-party geometry. Map Monaco theme, syntax, diff and font options from the resolved tokens through one adapter. No hard-coded second palette. If Tailwind v4 is already used, reset defaults with `@theme { --*: initial; }` and map only approved tokens via `@theme inline`. Ban arbitrary-value utilities. Enforce through lint plus a token parity test.
- White canvas, restrained cool secondary surfaces, generous spacing, hairline separators, monochrome line icons from `client/src/Icon.jsx`. No illustration, purple gradients, glass effects, Inter defaults, dashboard card grids, decorative blobs, floating badges or ornamental shadows. Only dialogs and open menus float. The one place for color pictures is the language lists, which show each language's own logo from `client/public/languages/`. Prioritize actual work and readable instructions.
- Primary buttons use `--primary` with white text, the field radius and a minimum 44px target. Shift to the hover color and lift on hover, pressed color and scale on active. `--accent` is for active marks only, never for text. `--danger` with white text is only for confirming a removal. The compact Remove launcher is a soft red pill. Secondary buttons are white with a visible edge. Keep visible keyboard focus with offset, labeled icons, disabled and busy states, reduced-motion support and non-color cues. Require WCAG AA text contrast and 3:1 meaningful controls. Hairlines are decorative only.
- The lobby is a split layout: the project title and “Let’s get started.” on the left, a compact picker on the right, and Join with code in the header. The workspace has two columns and no right rail. The sidebar holds participants above the question, with Difficulty & room settings pinned at its bottom. The editor fills the rest, with output, Run and Submit anchored below it. Output and feedback open in a drawer above that bar, so nothing empty stays on screen. Preserve the editor and focus when panes resize. On narrow screens the question stacks above the editor, participants open from the count in the header, and the page never scrolls sideways. Dialogs trap then restore focus and support Escape. The QR dialog offers a copyable link.
- Prove the design on lobby, editor, long-name roster, all feedback levels, peer diff, modal, loading, empty, offline, error and success states. Check 390, 768 and 1440px widths, 200% zoom, keyboard navigation and reduced motion. Check clipping, overflow, hover, press, contrast, focus and stale status. Use browser checks when available.
