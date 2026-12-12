/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { BAR } from './features/analytics/BarChart'

// Read from disk: Vitest hands CSS imports (even ?raw) to tests as empty strings.
const css = readFileSync(`${process.cwd()}/src/index.css`, 'utf8')
const offline = readFileSync(`${process.cwd()}/public/offline.css`, 'utf8')

/** The theme's colours (src/index.css) must keep text and buttons readable: WCAG AA, 4.5:1 for text, 3:1 for borders. */
const vars = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]))

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `fg` at `alpha` over `bg`, as Tailwind's `bg-brand/15` paints it. */
function tint(fg: string, bg: string, alpha: number) {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16)
  return `#${[1, 3, 5].map((i) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`
}

const SURFACES = ['bg', 'surface', 'raised'] as const

test('the theme defines every role colour', () => {
  for (const name of ['bg', 'surface', 'raised', 'line', 'edge', 'ink', 'muted', 'brand', 'brand-ink', 'brand-deep', 'brand-deep-ink', 'action', 'action-ink', 'action-deep', 'link', 'accent', 'good', 'warn', 'bad', 'scrim'])
    expect(vars[name], name).toMatch(/^#[0-9a-f]{6}$/i)
})

test.each(['ink', 'muted', 'link', 'accent', 'good', 'warn', 'bad'])('%s text is AA (4.5:1) on every surface and on its own 15% pill', (text) => {
  // The link's pill is tinted from brand, the light orange's (offers) from action
  const pillOf: Record<string, string> = { link: 'brand', accent: 'action' }
  for (const s of SURFACES) {
    expect(contrast(vars[text], vars[s]), `${text} on ${s}`).toBeGreaterThanOrEqual(4.5)
    const pill = tint(vars[pillOf[text] ?? text], vars[s], 0.15)
    expect(contrast(vars[text], pill), `${text} on its pill over ${s}`).toBeGreaterThanOrEqual(4.5)
  }
})

test('two oranges that look different, as the two blues do: the light orange (accent) is clearly lighter than the main button (action), and pressed (action-deep) darker', () => {
  // accent #ffc091 vs action #f58a07 is 1.55:1; the old #ff9a1a was 1.16:1 and looked the same
  expect(contrast(vars.accent, vars.action)).toBeGreaterThanOrEqual(1.4)
  expect(luminance(vars['action-deep'])).toBeLessThan(luminance(vars.action))
})

test('nothing is tinted from the light orange (it turns grey over navy): pills, offer cards and unread cards use action/NN', () => {
  const offenders: string[] = []
  for (const file of readdirSync(`${process.cwd()}/src`, { recursive: true, encoding: 'utf8' }))
    if (/\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)) {
      const source = readFileSync(`${process.cwd()}/src/${file}`, 'utf8')
      if (/\b(bg|border|ring|from|to|via|outline|divide|shadow)-accent\/\d+/.test(source)) offenders.push(file)
    }
  expect(offenders).toEqual([])
})

test('buttons: the main button (navy on orange) is AA, pressed too; navy on the brand blue (the avatar\'s initial) is AA; the brand blue (focus ring, selected edges) shows 3:1 on every surface', () => {
  expect(contrast(vars['action-ink'], vars.action)).toBeGreaterThanOrEqual(4.5)
  expect(contrast(vars['action-ink'], vars['action-deep'])).toBeGreaterThanOrEqual(4.5)
  expect(contrast(vars['brand-ink'], vars.brand)).toBeGreaterThanOrEqual(4.5)
  for (const s of SURFACES) expect(contrast(vars.brand, vars[s]), `brand on ${s}`).toBeGreaterThanOrEqual(3)
})

test('input borders (edge) show 3:1 on every surface', () => {
  for (const s of SURFACES) expect(contrast(vars.edge, vars[s]), `edge on ${s}`).toBeGreaterThanOrEqual(3)
})

test('placeholders (muted at 75%) are AA on an input (surface)', () => {
  expect(contrast(tint(vars.muted, vars.surface, 0.75), vars.surface)).toBeGreaterThanOrEqual(4.5)
})

test('placeholders are never faded below 75% of the muted colour (muted/60 was 3.6:1)', () => {
  const offenders: string[] = []
  for (const file of readdirSync(`${process.cwd()}/src`, { recursive: true, encoding: 'utf8' }))
    if (/\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)) {
      const source = readFileSync(`${process.cwd()}/src/${file}`, 'utf8')
      if ([...source.matchAll(/placeholder:text-muted\/(\d+)/g)].some((m) => Number(m[1]) < 75)) offenders.push(file)
    }
  expect(offenders).toEqual([])
})

test('a switch shows its track and knob: off, the edge ring 3:1 on a surface and the knob (ink) 3:1 on the raised track; on, the knob (navy) 3:1 on the brand blue', () => {
  expect(contrast(vars.edge, vars.surface)).toBeGreaterThanOrEqual(3)
  expect(contrast(vars.ink, vars.raised)).toBeGreaterThanOrEqual(3)
  expect(contrast(vars['brand-ink'], vars.brand)).toBeGreaterThanOrEqual(3)
})

test('a selected chip (deep blue) has white text at AA; navy is never put on it', () => {
  expect(contrast(vars['brand-deep-ink'], vars['brand-deep'])).toBeGreaterThanOrEqual(4.5)
  // Why it is white: navy on the deep blue would be under AA
  expect(contrast(vars['brand-ink'], vars['brand-deep'])).toBeLessThan(4.5)
})

test('the deep blue only fills a selected item: never text, an icon, a line or a bar, and always with white text and a brand edge', () => {
  const offenders: string[] = []
  for (const file of readdirSync(`${process.cwd()}/src`, { recursive: true, encoding: 'utf8' }))
    if (/\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)) {
      const source = readFileSync(`${process.cwd()}/src/${file}`, 'utf8')
      if (/\b(text|border|fill|stroke|ring|from|to|divide|outline)-brand-deep\b(?!-ink)/.test(source)) offenders.push(`${file}: deep blue not as a fill`)
      // Each class string on its own (single, double or backtick quotes; never across quotes or lines)
      for (const m of source.matchAll(/(['"`])[^'"`\n]*\bbg-brand-deep\b[^'"`\n]*\1/g))
        if (!/\btext-brand-deep-ink\b/.test(m[0]) || !/\bborder-brand\b/.test(m[0])) offenders.push(`${file}: ${m[0]}`)
    }
  expect(offenders).toEqual([])
})

test('brand blue is never used as text (it is under 4.5:1 on the navy surfaces; text uses link)', () => {
  const offenders: string[] = []
  for (const file of readdirSync(`${process.cwd()}/src`, { recursive: true, encoding: 'utf8' }))
    if (/\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)) {
      const source = readFileSync(`${process.cwd()}/src/${file}`, 'utf8')
      if (/\btext-brand(?![-\w])/.test(source)) offenders.push(file)
    }
  expect(offenders).toEqual([])
})

test('a danger button (bad on bad/15, bad/20 on hover) is AA on the page and on a surface', () => {
  for (const under of ['bg', 'surface'] as const)
    for (const alpha of [0.15, 0.2]) expect(contrast(vars.bad, tint(vars.bad, vars[under], alpha)), `bad on bad/${alpha * 100} over ${under}`).toBeGreaterThanOrEqual(4.5)
})

test('navy text on a status colour is AA: banners, and the counts on the bottom bar (navy on the status red)', () => {
  for (const c of ['good', 'warn', 'bad']) expect(contrast(vars.bg, vars[c]), c).toBeGreaterThanOrEqual(4.5)
})

test('the offline page uses the same colours', () => {
  for (const name of ['bg', 'ink', 'muted', 'action', 'action-ink']) expect(offline.toLowerCase()).toContain(vars[name].toLowerCase())
})

test('the main button disabled is grey at full strength, AA: muted on raised, never faded (60% made it 3.4:1)', () => {
  expect(contrast(vars.muted, vars.raised)).toBeGreaterThanOrEqual(4.5)
  const ui = readFileSync(`${process.cwd()}/src/components/ui.tsx`, 'utf8')
  const primary = ui.match(/primary:\s*'([^']*)'/)![1]
  for (const c of ['disabled:bg-raised', 'disabled:text-muted', 'disabled:opacity-100']) expect(primary).toContain(c)
})

test('a disabled secondary button (60% opacity: ink on raised) keeps its label at 3:1 or more on every surface', () => {
  for (const s of SURFACES) {
    const label = tint(vars.ink, vars[s], 0.6)
    const fill = tint(vars.raised, vars[s], 0.6)
    expect(contrast(label, fill), `a disabled secondary button over ${s}`).toBeGreaterThanOrEqual(3)
  }
})

test('the analytics chart draws its bars in the brand blue', () => {
  expect(BAR.toLowerCase()).toBe(vars.brand.toLowerCase())
})
