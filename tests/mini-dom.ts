// A small stand-in for the page, to run the console's inline scripts in a
// test: elements parsed from innerHTML into a tree, the selectors and events
// those scripts use, and nothing else.
type Ev = { type: string; target: MiniEl; preventDefault(): void; [k: string]: unknown }
type Listener = (this: MiniEl, e: Ev) => unknown
const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link'])
const unescape = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export class MiniEl {
  attrs: Record<string, string> = {}
  children: (MiniEl | string)[] = []
  parent: MiniEl | null = null
  value = ''
  checked = false
  disabled = false
  open = false
  hidden = false
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  selectionStart: number | null = null
  selectionEnd: number | null = null
  scrolledTo = 0
  private listeners: Record<string, Listener[]> = {}
  constructor(public tagName: string, public doc: MiniDoc) {}

  get id(): string { return this.attrs.id ?? '' }
  get className(): string { return this.attrs.class ?? '' }
  set className(v: string) { this.attrs.class = v }
  getAttribute(n: string): string | null { return this.attrs[n] ?? null }
  hasAttribute(n: string): boolean { return n in this.attrs }
  setAttribute(n: string, v: string): void { this.attrs[n] = v }

  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('') }
  set textContent(v: string) { this.children = [v] }
  set innerHTML(html: string) {
    if (this.doc.activeElement && this.contains(this.doc.activeElement)) this.doc.activeElement = null
    for (const c of this.children) if (typeof c !== 'string') c.parent = null
    this.children = []
    let at: MiniEl = this
    for (const m of html.matchAll(/<(\/?)([a-z0-9]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/g)) {
      if (m[4] !== undefined) { at.children.push(unescape(m[4])); continue }
      if (m[1]) { if (at !== this) at = at.parent!; continue }
      const el = new MiniEl(m[2]!.toUpperCase(), this.doc)
      for (const a of m[3]!.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) el.attrs[a[1]!] = unescape(a[2] ?? '')
      el.value = el.attrs.value ?? ''
      el.checked = 'checked' in el.attrs
      el.disabled = 'disabled' in el.attrs
      el.open = 'open' in el.attrs
      el.parent = at
      at.children.push(el)
      if (!VOID.has(m[2]!)) at = el
    }
    for (const el of this.all()) {
      if (el.tagName === 'TEXTAREA') el.value = el.textContent
      if (el.tagName === 'SELECT') el.value = (el.all().find((o) => 'selected' in o.attrs) ?? el.all()[0])?.attrs.value ?? ''
    }
  }

  appendChild(el: MiniEl): MiniEl { el.parent = this; this.children.push(el); return el }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null }
  contains(el: MiniEl | null): boolean { for (let e = el; e; e = e.parent) if (e === this) return true; return false }
  all(): MiniEl[] { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [c, ...c.all()])) }

  private is(sel: string): boolean {
    const parts = sel.match(/^[a-z][\w-]*|#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/g)
    if (!parts || parts.join('') !== sel) throw new Error(`mini-dom can't read the selector ${sel}`)
    return parts.every((p) => {
      if (p[0] === '#') return this.id === p.slice(1)
      if (p[0] === '.') return this.className.split(' ').includes(p.slice(1))
      if (p[0] !== '[') return this.tagName === p.toUpperCase()
      const [, name, value] = p.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/)!
      return name! in this.attrs && (value === undefined || this.attrs[name!] === value)
    })
  }
  matches(selectors: string): boolean {
    return selectors.split(',').some((s) => {
      const chain = s.trim().split(/\s+/)
      if (!this.is(chain.pop()!)) return false
      let up = this.parent
      while (chain.length) {
        while (up && !up.is(chain.at(-1)!)) up = up.parent
        if (!up) return false
        chain.pop()
        up = up.parent
      }
      return true
    })
  }
  querySelectorAll(sel: string): MiniEl[] { return this.all().filter((e) => e.matches(sel)) }
  querySelector(sel: string): MiniEl | null { return this.querySelectorAll(sel)[0] ?? null }
  closest(sel: string): MiniEl | null { for (let e: MiniEl | null = this; e; e = e.parent) if (e.matches(sel)) return e; return null }

  addEventListener(type: string, f: Listener): void { (this.listeners[type] ??= []).push(f) }
  /** Fires on the element, then up through the ones around it. */
  fire(type: string, more: Record<string, unknown> = {}): void {
    const e: Ev = { type, target: this, preventDefault() {}, ...more }
    const path: MiniEl[] = []
    for (let el: MiniEl | null = this; el; el = el.parent) path.push(el)
    for (const el of path) for (const f of el.listeners[type] ?? []) f.call(el, e)
  }
  click(): void { if (!this.disabled) this.fire('click') }
  focus(): void { this.doc.activeElement = this }
  setSelectionRange(a: number, b: number): void { this.selectionStart = a; this.selectionEnd = b }
  scrollIntoView(): void { this.scrolledTo++ }
}

export class MiniDoc {
  activeElement: MiniEl | null = null
  readonly body = new MiniEl('BODY', this)
  private listeners: Record<string, ((e: unknown) => void)[]> = {}
  createElement(tag: string): MiniEl { return new MiniEl(tag.toUpperCase(), this) }
  addEventListener(type: string, f: (e: unknown) => void): void { (this.listeners[type] ??= []).push(f) }
  /** What the browser tells the whole page, before the element. */
  fire(type: string, target: MiniEl): void { for (const f of this.listeners[type] ?? []) f({ type, target }) }
}

/** Lets promises and zero-length timers run. */
export const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)) }
