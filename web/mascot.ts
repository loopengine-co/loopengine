// LoopEngine's mascot: a small robot with a rounded helmet, a dark visor
// and teal eyes that blink now and then, an antenna tipped in the accent
// colour, and two short arms (it perches on the edge of what it sits on).
// Plain SVG and CSS, no image file, so it's crisp at any size, follows the
// theme, and loads nothing. Used on Home, Agents and Chat; Schedules,
// Workflows and Goals have their own (below).

export const MASCOT_CSS = `
  .le-mascot .le-mascot-eye { transform-box: fill-box; transform-origin: center; animation: le-mascot-blink 6s infinite; }
  .le-mascot .le-mascot-tip { animation: le-mascot-glow 3s ease-in-out infinite; }
  @keyframes le-mascot-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(.1); } }
  @keyframes le-mascot-glow { 0%, 100% { opacity: 1; } 50% { opacity: .55; } }
  @media (prefers-reduced-motion: reduce) { .le-mascot .le-mascot-eye, .le-mascot .le-mascot-tip { animation: none; } }
`

/** The mascot at `size` pixels wide. */
// Each robot's gradients get their own ids: two on one page (Your agents
// and Hire an agent) would otherwise share them, and the browser takes the
// first, which may sit in a hidden view, leaving the other robot unpainted.
let mascotCount = 0
export function mascotSvg(size: number): string {
  const n = ++mascotCount
  return `<svg class="le-mascot" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="leMascotHead${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5254"/><stop offset="1" stop-color="#1c2224"/></linearGradient>
    <linearGradient id="leMascotBody${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4244"/><stop offset="1" stop-color="#1c2224"/></linearGradient>
  </defs>
  <path d="M32 5.5v6" stroke="#2a3133" stroke-width="2.4" stroke-linecap="round"/>
  <circle class="le-mascot-tip" cx="32" cy="4.5" r="3" fill="var(--accent)"/>
  <rect x="11" y="10.5" width="42" height="30" rx="15" fill="url(#leMascotHead${n})"/>
  <rect x="13.5" y="12.5" width="37" height="8" rx="4" fill="#ffffff" opacity=".08"/>
  <rect x="17.5" y="17" width="29" height="16" rx="8" fill="#0b1012"/>
  <rect class="le-mascot-eye" x="23.5" y="20.5" width="5.5" height="9" rx="2.75" fill="#5ff0d2"/>
  <rect class="le-mascot-eye" x="35" y="20.5" width="5.5" height="9" rx="2.75" fill="#5ff0d2"/>
  <rect x="27.5" y="40" width="9" height="4.5" rx="2" fill="#2a3133"/>
  <rect x="21" y="43.5" width="22" height="11" rx="5.5" fill="url(#leMascotBody${n})"/>
  <path d="M22 47.5c-4.5 1.2-6.5 4.6-7 9.5" stroke="#2a3133" stroke-width="4" stroke-linecap="round"/>
  <path d="M42 47.5c4.5 1.2 6.5 4.6 7 9.5" stroke="#2a3133" stroke-width="4" stroke-linecap="round"/>
</svg>`
}

// The mascot's kin for the pages about time, flow and aims: the same dark
// helmet metal, the teal of its eyes and the accent of its antenna, with
// one small motion each (none when motion is reduced). Each is the
// `le-mascot` class, so it sits where the mascot sat.
export const PAGE_ART_CSS = `
  .le-art-hand { transform-origin: 32px 33px; animation: le-art-turn 12s linear infinite; }
  .le-art-pulse { transform-box: fill-box; transform-origin: center; animation: le-art-pulse 3s ease-in-out infinite; }
  .le-art-run { offset-rotate: 0deg; animation: le-art-run 3.6s ease-in-out infinite; }
  @keyframes le-art-turn { to { transform: rotate(360deg); } }
  @keyframes le-art-pulse { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.25); opacity: .6; } }
  @keyframes le-art-run { 0% { offset-distance: 0%; opacity: 0; } 10%, 90% { opacity: 1; } 100% { offset-distance: 100%; opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .le-art-hand, .le-art-pulse, .le-art-run { animation: none; } }
`

/** Schedules: a round clock, its minute hand going round, an accent bell
 * on top. */
export function scheduleArtSvg(size: number): string {
  return `<svg class="le-mascot le-art" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <defs><linearGradient id="leArtClock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5254"/><stop offset="1" stop-color="#1c2224"/></linearGradient></defs>
  <path d="M14 14.5 9.5 10M50 14.5l4.5-4.5" stroke="#2a3133" stroke-width="4" stroke-linecap="round"/>
  <circle class="le-mascot-tip" cx="32" cy="5" r="3" fill="var(--accent)"/>
  <path d="M32 8v4" stroke="#2a3133" stroke-width="2.4" stroke-linecap="round"/>
  <circle cx="32" cy="33" r="22" fill="url(#leArtClock)"/>
  <circle cx="32" cy="33" r="16.5" fill="#0b1012"/>
  <path d="M32 19v2.5M32 44.5V47M18 33h2.5M43.5 33H46" stroke="#5ff0d2" stroke-width="2" stroke-linecap="round" opacity=".55"/>
  <path d="M32 33v-7" stroke="#5ff0d2" stroke-width="3" stroke-linecap="round"/>
  <path class="le-art-hand" d="M32 33h9" stroke="#5ff0d2" stroke-width="2.4" stroke-linecap="round"/>
  <circle cx="32" cy="33" r="2.4" fill="var(--accent)"/>
  <rect x="14.5" y="15" width="35" height="6" rx="3" fill="#ffffff" opacity=".06"/>
</svg>`
}

/** Workflows: three steps joined by a line, a teal spark running along
 * it from the first to the last. */
export function workflowArtSvg(size: number): string {
  const path = 'M12 12 V32 H52 V52'
  return `<svg class="le-mascot le-art" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <defs><linearGradient id="leArtStep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5254"/><stop offset="1" stop-color="#1c2224"/></linearGradient></defs>
  <path d="${path}" stroke="#2a3133" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="3" y="4" width="18" height="16" rx="6" fill="url(#leArtStep)"/>
  <rect x="23" y="24" width="18" height="16" rx="6" fill="url(#leArtStep)"/>
  <rect x="43" y="44" width="18" height="16" rx="6" fill="url(#leArtStep)"/>
  <rect x="7" y="9" width="10" height="6" rx="3" fill="#0b1012"/>
  <rect x="27" y="29" width="10" height="6" rx="3" fill="#0b1012"/>
  <rect x="47" y="49" width="10" height="6" rx="3" fill="#0b1012"/>
  <circle cx="12" cy="12" r="1.8" fill="#5ff0d2"/>
  <circle cx="32" cy="32" r="1.8" fill="#5ff0d2"/>
  <circle cx="52" cy="52" r="1.8" fill="var(--accent)"/>
  <circle class="le-art-run" r="2.4" fill="#5ff0d2" style="offset-path: path('${path}')"/>
</svg>`
}

/** Goals: a target of dark rings, its teal centre pulsing, an accent flag
 * planted in it. */
export function goalArtSvg(size: number): string {
  return `<svg class="le-mascot le-art" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <defs><linearGradient id="leArtTarget" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5254"/><stop offset="1" stop-color="#1c2224"/></linearGradient></defs>
  <circle cx="30" cy="36" r="24" fill="url(#leArtTarget)"/>
  <circle cx="30" cy="36" r="17" fill="#0b1012"/>
  <circle cx="30" cy="36" r="11" fill="url(#leArtTarget)"/>
  <circle cx="30" cy="36" r="5.5" fill="#0b1012"/>
  <circle class="le-art-pulse" cx="30" cy="36" r="3" fill="#5ff0d2"/>
  <path d="M30 36 V8" stroke="#2a3133" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M31 8h15l-4 5 4 5H31z" fill="var(--accent)"/>
  <rect x="12" y="17" width="36" height="6" rx="3" fill="#ffffff" opacity=".06"/>
</svg>`
}
