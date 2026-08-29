# Brand & UI Guidelines

**Digital Point — Design Architecture / The Humanist Depth Doctrine**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-SOP-DSN-001` |
| **Department** | Design Architecture |
| **Classification** | Internal — Tier 2 and above (read); Tier 1 (amend) |
| **Owner** | Kenneth — Head of Design |
| **Approver** | Duke Xorlali Hanyabui — Co-Founder & Executive Director || Gabriel Dylan Owusu Afriyie — Co-Founder & Executive Director |
| **Directive Authority** | Duke Xorlali Hanyabui — Co-Founder & Executive Director || Gabriel Dylan Owusu Afriyie — Co-Founder & Executive Director |
| **Applies To** | Mission Control Panel, all Digital Point corporate identity, all client-facing deliverables |
| **Parent Document** | `DP-SOP-ENG-001` — protocols inherited by reference |
| **Review Cadence** | Quarterly |

> **Inheritance.** The Strict Isolation Doctrine, the Stop-Loss Clause, and the
> Execution Contract (`DP-SOP-ENG-001`, Part I) apply in full. A design change is
> a code change. `npx tsc --noEmit`, `npm run lint`, and `npx next build` gate
> every commit that touches a component, a token, or a class string.

> **A design system is not a mood board.** It is a set of constraints binding
> enough that two engineers who have never spoken produce interfaces that look
> like one hand made them. The aesthetic has changed. **The rigour has not.**
> Everything below is stated as a rule, because a preference is something an
> engineer at 23:00 can talk themselves out of.

---

## Revision 2.0 — Directive Summary

Revision 1.0 enforced a Neo-Brutalist doctrine: pitch black, zero radius, hard
offset shadows, monochrome identity, colour permitted only as semantic signal.

**That doctrine is withdrawn in its entirety by executive directive.**

Digital Point's platform is now targeted at **Modern Silicon Valley Humanism** —
the register of premium enterprise software built by teams who treat approachability
as a first-class engineering requirement rather than a concession. Depth, warmth,
clarity, and generous geometry.

| | Rev 1.0 — withdrawn | Rev 2.0 — in force |
|---|---|---|
| **Doctrine** | Material Honesty | **Humanist Depth** |
| **Modes** | Obsidian / Concrete | **Midnight / Daylight** |
| **Radius** | `0` absolute | **12–24px, generous by default** |
| **Shadow** | Hard offset, zero blur | **Soft, layered, ambient** |
| **Identity** | Monochrome, no waiver | **Full-colour brand gradient, sanctioned** |
| **Colour** | Semantic signal only | **Brand and semantic colour throughout chrome** |
| **Surfaces** | Flat ink scale | **Layered depth, frosted glass** |
| **Typography** | Inter / JetBrains Mono, high contrast | **Inter / JetBrains Mono, softened** |

**What is deliberately retained:** the two-typeface system, the component
taxonomy and its one-directional dependency rule, the component contract, the
four mandatory data states, the accessibility floor, and every automated CI gate.
The rules being enforced have inverted. **The enforcement has not weakened.**

---

## Table of Contents

- [Part 0 — Standing Rulings](#part-0--standing-rulings)
- [Part I — The Humanist Depth Doctrine](#part-i--the-humanist-depth-doctrine)
- [Part II — Sanctioned Modes](#part-ii--sanctioned-modes)
- [Part III — Colour Architecture](#part-iii--colour-architecture)
- [Part IV — Typography](#part-iv--typography)
- [Part V — Depth: Radius, Shadow, Glass, Space](#part-v--depth-radius-shadow-glass-space)
- [Part VI — Iconography](#part-vi--iconography)
- [Part VII — Motion](#part-vii--motion)
- [Part VIII — Component Architecture](#part-viii--component-architecture)
- [Part IX — Signature Interaction Patterns](#part-ix--signature-interaction-patterns)
- [Part X — Accessibility](#part-x--accessibility)
- [Part XI — Enforcement](#part-xi--enforcement)
- [Appendices](#appendix-a--ratified-tailwind-configuration)

---

# Part 0 — Standing Rulings

Rev 1.0 ruled on four contradictions. All four rulings are **reversed** by
executive directive. The reversals are recorded here in full, because a design
system that quietly changes its mind teaches engineers that its rules are
negotiable.

## Ruling 1 — Corporate Identity: **FULL COLOUR. Sanctioned and preferred.**

The Digital Point mark renders in its **cyan-to-blue gradient** as the primary,
preferred, default expression. Application chrome, documents, decks, signatures,
invoices, client deliverables, social avatars, favicons.

The existing assets — `logo.png` and `logo201.png` — are **reinstated as
compliant primary assets.** Rev 1.0's withdrawal of them is rescinded.

**`DP-FIND-15` is WITHDRAWN.** The monochrome variants cut under Rev 1.0 are
retained in the asset library, demoted to the constrained-reproduction role they
properly occupy: single-colour printing, embroidery, engraving, and any surface
that cannot carry a gradient. They are no longer the primary mark.

## Ruling 2 — Application Chrome: **COLOUR THROUGHOUT.**

Colour is no longer restricted to semantic signal. Brand colour, gradient, and
tinted surfaces are sanctioned across navigation, headers, primary actions,
selected states, data visualisation, and empty-state illustration.

**`DP-WAIVER-01` is DISSOLVED.** The Financial Ledger's vibrant gradient
departure — tolerated under Rev 1.0 as debt with an expiry date — is **ratified
as house style** and becomes the reference implementation other modules are
brought up to, rather than the exception they were kept away from.

**The constraint that survives:** colour must still *mean* something or *belong*
to the brand. Decorative colour drawn from outside the ratified palette is
prohibited under `H-4`. Freedom of palette is not freedom from a palette.

## Ruling 3 — Light Mode: **CO-EQUAL.**

Rev 1.0 retained light mode narrowly, as an accessibility accommodation.

**Light mode is promoted to a co-equal, first-class mode: Daylight.** It receives
a full token scale, full design review, and equal QA weight. It is not a
degraded rendering of the dark theme and is not to be treated as one.

**Daylight is the default for new users.** Midnight is opt-in. Premium enterprise
software in this register leads with light; users who prefer dark will find it in
seconds.

## Ruling 4 — Corporate Documents: **UNIFIED.**

**`DP-WAIVER-02` is DISSOLVED.** The separate navy/gold/teal document accent
system is retired.

Corporate documents, decks, and client deliverables now draw from **the same
brand palette as the platform.** The Rev 1.0 split existed because a monochrome
screen doctrine could not survive a boardroom; that tension no longer exists.
**One brand, one palette, one system, across every surface Digital Point
produces.**

`DP-EXB-001` and any collateral issued under the navy/gold system are reissued
against this palette at their next revision. Not before — reissuing a signed
executive document to change its colours is not a good use of anyone's time.

---

# Part I — The Humanist Depth Doctrine

## 1.1 The Principle

> **An interface should feel like it was designed by people who expected other
> people to use it for eight hours a day.**

Digital Point's interface language now draws from the register of premium
consumer-grade enterprise software: surfaces that layer, light that behaves
plausibly, geometry that is generous rather than defensive, and colour used to
orient rather than to alarm.

The doctrine rests on three properties.

**Depth.** Hierarchy is communicated by apparent elevation. A card sits above its
canvas. A modal sits above the card. A tooltip sits above everything. Soft
ambient shadow and subtle surface-tone shifts make that stack legible without a
single border.

**Approachability.** Generous radii, comfortable spacing, and warm neutrals lower
the perceived cost of engaging with a dense operational tool. Mission Control
Panel is an operator console handling security findings, financial records, and
delivery pressure. **The interface should not add to that load.**

**Clarity.** Nothing above is licence for decoration. Every gradient, blur, and
shadow either communicates elevation, expresses the brand, or is removed.

## 1.2 The Five Absolutes

Violations are build failures, not review comments.

| # | Absolute | Enforcement |
|---|---|---|
| **H-1** | **No sharp corners on interactive or container surfaces.** Radius is applied per the ratified scale. `rounded-none` is prohibited except on full-bleed edges and table cell interiors. | Lint rule bans `rounded-none` on component roots. |
| **H-2** | **No hard-offset shadows.** All elevation is soft, blurred, and multi-layered per the ratified scale. | Lint rule bans `shadow-[Npx_Npx_0px*]`. |
| **H-3** | **No hairline structural borders as the primary elevation cue.** Depth is carried by shadow and surface tone; borders are a secondary refinement at 1px. | Lint rule bans `border-2` and `border-4` on component roots. |
| **H-4** | **No colour outside the ratified palette.** No arbitrary hex in components. No raw Tailwind palette classes. | Lint rule bans `-[#` and `(bg\|text\|border)-(zinc\|slate\|gray)-`. |
| **H-5** | **No text placed directly over a blurred backdrop without a scrim.** See Part X. | Lint rule + mandatory contrast measurement. |

> **`H-5` is not a stylistic rule.** Frosted glass is the single most common
> source of accessibility regression in this design register, because contrast
> over a blurred surface varies with whatever happens to be behind it. It is
> mandated here as an absolute for the same reason the others are.

## 1.3 What Rev 1.0 Got Right, and Is Kept

Three properties of the previous doctrine are retained on their merits and are
not up for renegotiation:

- **Token-driven colour.** Zero arbitrary hex in components. The palette changed; the discipline did not.
- **Honest data states.** An empty list says the data does not exist. It never renders placeholder rows. This is `README.md`'s UI Integrity Doctrine and it is a governance property, not an aesthetic one.
- **The machine/human typographic split.** Monospace means the value came from the system and is exact. It is the fastest-learned convention in the interface.

---

# Part II — Sanctioned Modes

Digital Point produces work in three registers. Each is closed. Nothing is
invented outside them, and they are never mixed within a single surface.

## 2.1 Mode DAYLIGHT — Default

**Applies to:** Mission Control Panel default, all internal tooling, print, client-facing deliverables.

| Property | Specification |
|---|---|
| Canvas | `#F8FAFC` — cool off-white, never pure white |
| Surfaces | `#FFFFFF` raised · `#F1F5F9` recessed · `#E2E8F0` sunken |
| Text | `#0F172A` primary · `#475569` secondary · `#64748B` tertiary |
| Borders | `#E2E8F0` default · `#CBD5E1` emphasis — 1px, refinement only |
| Radius | 12px default, 16–24px on containers |
| Shadow | Soft, layered, cool-tinted |
| Glass | `bg-white/70` + `backdrop-blur-xl` + inner highlight |
| Brand | Cyan-to-blue gradient on primary actions and identity |

## 2.2 Mode MIDNIGHT — Opt-in Dark

**Applies to:** the dark theme, low-light environments, extended-session use.

Structurally identical to Daylight. Same radii, same shadow geometry, same
spacing, same type hierarchy. **Not a colour inversion** — dark surfaces carry a
deliberate blue-slate warmth rather than neutral grey, and shadows are
supplemented by inner highlights because shadow alone reads poorly on dark
grounds.

| Property | Specification |
|---|---|
| Canvas | `#0B1220` — deep blue-slate, deliberately not black |
| Surfaces | `#111A2B` · `#162135` · `#1D2A40` · `#22314A` elevated |
| Text | `#F8FAFC` primary · `#CBD5E1` secondary · `#94A3B8` tertiary |
| Borders | `rgba(255,255,255,0.08)` default · `rgba(255,255,255,0.14)` emphasis |
| Glass | `bg-slate-900/70` + `backdrop-blur-xl` + `inset 0 1px 0 rgba(255,255,255,0.06)` |

> **Why `#0B1220` and not `#000000`.** Pure black against light text produces
> maximum luminance contrast, which reads as halation — text appears to glow and
> bleed, and it is a documented source of eye strain over long sessions. A deep
> blue-slate canvas holds well above the AAA floor, supports shadow legibly, and
> reads as considered rather than austere.

## 2.3 Mode CLIENT VERNACULAR — External Engagements

**The client's brand governs. Ours does not appear except as attribution.**

Unchanged from Rev 1.0 in substance. What transfers to client work is **method**,
not appearance:

- [ ] Token-driven — zero arbitrary hex in components
- [ ] Documented type scale and hierarchy
- [ ] WCAG 2.2 AA minimum, AAA on body text, **measured not assumed**
- [ ] Component contracts written before implementation
- [ ] Reduced-motion honoured
- [ ] Keyboard-complete
- [ ] Honest empty, loading, and error states

**Every client engagement produces its own token file.** Never a fork of ours
with the hues swapped.

## 2.4 Mode Selection

| Context | Mode | Negotiable |
|---|---|---|
| Mission Control Panel — new user default | DAYLIGHT | ❌ |
| Mission Control Panel — user preference | MIDNIGHT | ❌ |
| Corporate documents & decks | DAYLIGHT + brand palette | ❌ |
| Client software | CLIENT VERNACULAR | ❌ |
| Marketing site | DAYLIGHT | ❌ |

---

# Part III — Colour Architecture

## 3.1 The Brand Scale

Derived directly from the Digital Point mark. This is the identity, and it is now
load-bearing across the product.

| Token | Value | Use |
|---|---|---|
| `brand-50` | `#ECFEFF` | Tinted backgrounds, selected rows |
| `brand-100` | `#CFFAFE` | Hover tints, soft fills |
| `brand-200` | `#A5F3FC` | Borders on tinted surfaces |
| `brand-300` | `#67E8F9` | Accent text on dark grounds |
| `brand-400` | `#22D3EE` | **Gradient start.** Cyan anchor. |
| `brand-500` | `#06B6D4` | Primary brand — icons, links on light |
| `brand-600` | `#0891B2` | Hover on brand-500 |
| `brand-700` | `#0E7490` | Pressed |
| `brand-800` | `#155E75` | Deep accent |
| `brand-900` | `#164E63` | Deepest |

| Token | Value | Use |
|---|---|---|
| `accent-400` | `#60A5FA` | Accent text on dark |
| `accent-500` | `#3B82F6` | Secondary brand |
| `accent-600` | `#2563EB` | **Gradient end.** Blue anchor. Primary action fill. |
| `accent-700` | `#1D4ED8` | Hover |
| `accent-800` | `#1E40AF` | Pressed |

## 3.2 The Signature Gradient

> **`linear-gradient(135deg, #22D3EE 0%, #2563EB 100%)`**

This is the Digital Point gradient. It is the mark, and it is now the product.

**Sanctioned uses:**

- The logotype and aperture
- Primary action buttons
- Active navigation indicator
- Selected-state accent rails
- Progress and completion indicators
- Empty-state and onboarding illustration
- Data-visualisation series anchors
- Focus glow on primary controls

**Prohibited uses:**

- ❌ Behind body text of any length — legibility varies across the ramp
- ❌ On large background fills exceeding roughly one-quarter of the viewport
- ❌ At an angle other than `135deg`, unless following a defined path in an illustration
- ❌ With additional colour stops — **two stops, always**
- ❌ Combined with a second gradient on the same surface

> **Restraint is what makes it premium.** A gradient used on the primary action
> and the active nav item reads as identity. The same gradient on every card
> reads as a template. **One gradient per viewport is the working rule.**

## 3.3 Surface Scale

The `ink-*` and `concrete-*` scales of Rev 1.0 are retired. Surfaces are now
named by **role**, resolving per mode.

| Token | Daylight | Midnight | Role |
|---|---|---|---|
| `canvas` | `#F8FAFC` | `#0B1220` | The page ground |
| `surface` | `#FFFFFF` | `#111A2B` | **Default.** Cards, panels, list rows. |
| `surface-sunken` | `#F1F5F9` | `#0E1626` | Wells, inputs, recessed regions |
| `surface-raised` | `#FFFFFF` | `#162135` | Popovers, dropdowns, tooltips |
| `surface-overlay` | `#FFFFFF` | `#1D2A40` | Modals, drawers, command palette |
| `surface-hover` | `#F8FAFC` | `#1A2438` | Interactive hover |
| `surface-active` | `#F1F5F9` | `#22314A` | Selected, pressed |

**In Daylight, `surface` and `surface-raised` are both pure white** — separation
is carried entirely by shadow, which is the correct mechanism in a light theme.
In Midnight, shadow reads weakly, so surface tone does more of the work.
**This asymmetry is deliberate and must not be "corrected" for consistency.**

## 3.4 Border & Text

| Token | Daylight | Midnight |
|---|---|---|
| `border` | `#E2E8F0` | `rgba(255,255,255,0.08)` |
| `border-strong` | `#CBD5E1` | `rgba(255,255,255,0.14)` |
| `border-brand` | `#A5F3FC` | `rgba(34,211,238,0.30)` |
| `text-primary` | `#0F172A` | `#F8FAFC` |
| `text-secondary` | `#475569` | `#CBD5E1` |
| `text-tertiary` | `#64748B` | `#94A3B8` |
| `text-brand` | `#0891B2` | `#67E8F9` |
| `text-on-brand` | `#FFFFFF` | `#FFFFFF` |

## 3.5 Semantic Colour

Retained, softened, and extended with tinted surfaces so that status can occupy a
whole region rather than only a chip.

| Token | Base | Soft (Daylight) | Soft (Midnight) | Meaning |
|---|---|---|---|---|
| `success` | `#10B981` | `#ECFDF5` | `rgba(16,185,129,0.12)` | Complete, healthy, paid, deployed |
| `warning` | `#F59E0B` | `#FFFBEB` | `rgba(245,158,11,0.12)` | Attention required, at risk |
| `danger` | `#F43F5E` | `#FFF1F2` | `rgba(244,63,94,0.12)` | Critical, destructive, overdue |
| `info` | `#3B82F6` | `#EFF6FF` | `rgba(59,130,246,0.12)` | In progress, live, informational |

**Rules of application:**

1. **Soft tints may fill a surface.** A warning banner may carry a `warning-soft` background with a `warning` left rail. Base semantic colours remain reserved for text, icons, rails, and fills on small controls.
2. **Never alone.** Every semantic colour is accompanied by a text label and an icon. A colour-only status is invisible to roughly 8% of male users. Not optional, not negotiable, retained verbatim from Rev 1.0.
3. **Four states.** No tints, shades, or intermediates beyond those tabled. A fifth state is a design decision, not a colour decision.
4. **`danger` is rose, not red**, and deliberately so — it reads as serious without the alarm-panel quality of pure red in a tool people use all day.

---

# Part IV — Typography

## 4.1 🔴 Standing Finding — `DP-FIND-07` *(carried forward, still open)*

`tailwind.config.ts` registers **no `fontFamily` tokens whatsoever.** `font-sans`
and `font-mono` resolve to whatever the operating system supplies. **The mandated
Inter / JetBrains Mono stack is not in effect anywhere in the application.**

Every typographic rule below remains theoretical until this is remediated.
Appendix A carries the configuration; Appendix C carries the `next/font` loader.

## 4.2 The Two-Typeface System — Retained

| Face | Role |
|---|---|
| **Inter** | Human language. Neutral, high x-height, engineered for screen UI. |
| **JetBrains Mono** | Machine values. Fixed advance width, disambiguated `0`/`O` and `1`/`l`/`I`. |

**There is no third typeface. There is no display face. There is no accent face.**

## 4.3 The Mono Rule — Retained, Presentation Softened

> **If a machine produced the value, it renders in JetBrains Mono. If a human
> wrote it, it renders in Inter.**

The rule is unchanged. **Its presentation is softened.** Under Rev 1.0 an ID
rendered as a hard-bordered, uppercase, heavily-tracked chip. Under Rev 2.0 it
renders as a soft `brand-50` tinted pill with `rounded-md`, no border, and normal
tracking. **Same information, same convention, lower visual cost.**

| JetBrains Mono | Inter |
|---|---|
| Task IDs — `DP-001`, `EX-042` | Task titles |
| UUIDs, hashes, tokens | Descriptions, comments, messages |
| Timestamps, durations | Names, departments |
| Currency and numeric values | Buttons, navigation, headings |
| Stored enum values | Human-facing status labels |
| Table and column names, paths | Prose of any kind |
| Version strings, deployment IDs | Empty-state copy |
| Code and SQL | Error messages written for humans |

## 4.4 Type Scale — Softened

Rev 1.0's scale was tight and aggressively tracked. Rev 2.0 opens the leading,
neutralises most tracking, and raises the body size — the register of a modern
consumer application rather than a terminal.

| Step | Size / Leading | Face | Weight | Tracking |
|---|---|---|---|---|
| `display` | 36 / 44 | Inter | 700 | `-0.02em` |
| `title` | 28 / 36 | Inter | 700 | `-0.015em` |
| `heading` | 20 / 30 | Inter | 600 | `-0.01em` |
| `subheading` | 17 / 26 | Inter | 600 | `-0.005em` |
| `body` | **15 / 24** | Inter | 400 | `0` |
| `body-sm` | 13 / 20 | Inter | 400 | `0` |
| `label` | 13 / 18 | Inter | 500 | `0` |
| `meta` | 12 / 18 | **Mono** | 400 | `0` |
| `caption` | 12 / 16 | Inter | 400 | `0` |

**Changes from Rev 1.0, and why:**

- **Body 14 → 15px, leading 20 → 24.** The single highest-impact change for extended reading comfort.
- **`micro` retired.** Uppercase at 10px with `0.08em` tracking is a brutalist device. Replaced by `label` — sentence case, 13px, medium weight, no tracking.
- **Uppercase is no longer a system-wide convention.** Reserved for genuinely short status badges, where it aids scanning.
- **`title` added.** Rev 1.0's single `display` step forced awkward jumps in dense views.

**Rules retained:** `body` is the default. One `display` per view. Weights limited
to 400/500/600/700. No italics. Emphasis is weight or colour, never size.

## 4.5 Prose

- Measure capped at **68ch**
- Paragraph spacing `1.25em`, no indentation
- Inline code: `meta` mono on `surface-sunken`, `rounded-md`, `px-1.5`, no border
- Code blocks: `meta` mono on `surface-sunken`, `rounded-xl`, `p-4`, 1px `border`
- Blockquote: `border-l-2 border-brand-300`, `pl-4`, `text-secondary`

---

# Part V — Depth: Radius, Shadow, Glass, Space

## 5.1 Radius Scale

Rev 1.0's global `0px` override is removed. Radius is now a primary expressive
tool and is applied per role, not by preference.

| Token | Value | Applied to |
|---|---|---|
| `rounded-sm` | 6px | Tags, inline code, tight badges |
| `rounded-md` | 8px | Small controls, ID pills, chips |
| `rounded-lg` | 12px | **Default.** Buttons, inputs, list rows, avatars |
| `rounded-xl` | 16px | Cards, panels, popovers, dropdowns |
| `rounded-2xl` | 20px | Modals, drawers, command palette, feature cards |
| `rounded-3xl` | 28px | Hero surfaces, onboarding, empty-state illustration |
| `rounded-full` | 9999px | Avatars, pills, icon buttons, toggles |

**The nesting rule.** A child's radius must be **smaller** than its parent's, by
roughly the padding between them. A `rounded-xl` card with `p-4` contains
`rounded-lg` children. Equal radii on nested surfaces produce a visible optical
error that reads as sloppiness even to people who cannot name it.

**`rounded-none` is prohibited on component roots.** Permitted only on full-bleed
edges meeting the viewport, and on table cell interiors within an already-rounded
container.

## 5.2 Shadow Scale

Every shadow is **soft, blurred, multi-layered, and cool-tinted.** Light source is
directly overhead. Shadows carry elevation; they never carry emphasis.

| Token | Daylight value | Use |
|---|---|---|
| `shadow-xs` | `0 1px 2px rgba(15,23,42,.05)` | Subtle lift — table rows, inline chips |
| `shadow-sm` | `0 1px 3px rgba(15,23,42,.07), 0 1px 2px rgba(15,23,42,.04)` | Buttons at rest, inputs |
| `shadow` | `0 4px 12px -2px rgba(15,23,42,.08), 0 2px 6px -2px rgba(15,23,42,.04)` | **Default.** Cards, panels. |
| `shadow-md` | `0 8px 24px -4px rgba(15,23,42,.10), 0 4px 10px -4px rgba(15,23,42,.05)` | Hover elevation, popovers |
| `shadow-lg` | `0 16px 40px -8px rgba(15,23,42,.12), 0 6px 16px -6px rgba(15,23,42,.06)` | Dropdowns, tooltips |
| `shadow-xl` | `0 24px 60px -12px rgba(15,23,42,.16), 0 10px 24px -8px rgba(15,23,42,.08)` | Modals, drawers |
| `shadow-brand` | `0 8px 24px -6px rgba(37,99,235,.40)` | Primary action rest state |
| `shadow-brand-lg` | `0 12px 32px -8px rgba(37,99,235,.50)` | Primary action hover |

**Midnight.** Shadow alone reads weakly on dark grounds. Every elevated surface in
Midnight additionally carries an inner highlight —
`inset 0 1px 0 0 rgba(255,255,255,.06)` — which simulates a lit top edge and is
what makes the elevation legible. **This is not optional in Midnight; it is the
mechanism.**

**The elevation interaction:**

```tsx
// Cards lift on hover. Subtle, physical, no bounce.
className="
  rounded-xl bg-surface shadow transition-all duration-200 ease-out
  hover:shadow-md hover:-translate-y-0.5
"
```

## 5.3 Frosted Glass

Reserved for surfaces that float **above** content and need to signal that the
content below persists: modals, drawers, the sidebar, sticky headers, the command
palette.

```tsx
// DAYLIGHT
className="bg-white/70 backdrop-blur-xl border border-white/60 shadow-xl rounded-2xl"

// MIDNIGHT — the inner highlight is what makes glass read on a dark ground
className="
  bg-slate-900/70 backdrop-blur-xl border border-white/10 shadow-xl rounded-2xl
  [box-shadow:inset_0_1px_0_0_rgba(255,255,255,0.06),0_24px_60px_-12px_rgba(0,0,0,0.5)]
"
```

**Rules:**

| # | Rule |
|---|---|
| **G-1** | **Opacity floor: 70%.** Below that, contrast becomes unpredictable and `H-5` cannot be satisfied. |
| **G-2** | **Blur floor: `backdrop-blur-xl` (24px).** Weaker blur leaves background detail legible through the surface, which reads as a rendering fault. |
| **G-3** | **A scrim is mandatory behind body text.** See Part X. Glass is a container treatment, never a text background. |
| **G-4** | **Maximum two glass layers in the stack.** Glass over glass over glass is unreadable and expensive. |
| **G-5** | **A solid fallback is mandatory.** `@supports not (backdrop-filter: blur(1px))` must resolve to an opaque surface. |
| **G-6** | **Never on a scrolling list.** `backdrop-filter` recomputes per frame; on a long list it is the most reliable way to drop frames on mid-range hardware. |

## 5.4 Spatial Grid

**4px base unit.** Every dimension is a multiple.

| Token | px | Use |
|---|---|---|
| `1` | 4 | Icon-to-label |
| `2` | 8 | Tight internal padding |
| `3` | 12 | Control padding |
| `4` | 16 | **Default.** Card padding, standard gap |
| `5` | 20 | Comfortable card padding |
| `6` | 24 | Section separation |
| `8` | 32 | Major block separation |
| `12` | 48 | View gutters |
| `16` | 64 | Top-level view padding |

**Prohibited:** `p-7`, `gap-9`, `m-11`, or arbitrary values such as `p-[13px]`.

## 5.5 Layout Density — Relaxed

Rev 1.0 sized every control for maximum scan density. Rev 2.0 relaxes it. **The
board still shows enough rows; it no longer feels like a terminal.**

| Element | Rev 1.0 | Rev 2.0 |
|---|---|---|
| Table row | 40px | **48px** |
| List item | 48px | **56px** |
| Button (default) | 36px | **40px** |
| Button (compact) | 28px | **32px** |
| Input | 36px | **40px** |
| Sidebar item | 40px | **44px** |
| Tab | 36px | **40px** |

Touch targets remain 44×44 minimum on mobile, expanded via the hit area.

---

# Part VI — Iconography

**`lucide-react` exclusively.** No other icon set, no custom SVGs except the
Digital Point mark, no emoji in application chrome.

| Property | Rule |
|---|---|
| Style | Outline. Filled variants permitted **only** for active navigation state. |
| Stroke | `1.75` default — slightly softer than Rev 1.0's `1.5` at the larger sizes now in use. Never mixed within a surface. |
| Sizes | 14 / 16 / 18 / 20 / 24 px |
| Colour | Inherits `currentColor`. Brand colour permitted on active nav and primary actions. |
| Alone | Any icon-only control carries an `aria-label` and a tooltip. |
| Decoration | Permitted in empty states and onboarding, where an illustrative icon in `brand-100` genuinely aids comprehension. **Not in headings.** |

Standard assignments are unchanged from Rev 1.0 and remain fixed so operators
learn them once: `CheckSquare` task · `Users` department · `Calendar` timeline ·
`Banknote` finance · `ShieldCheck` vault · `Archive` armory ·
`MessageSquare` messages · `Search` search · `Settings` settings ·
`Activity` telemetry · `AlertOctagon` critical · `AlertTriangle` warning ·
`CheckCircle2` success · `Loader` active.

> ⚠️ **`DP-FIND-14` carried forward.** `package.json` declares
> `"lucide-react": "^1.24.0"`. Published versions have historically been on a
> `0.x` line. Confirm with `npm ls lucide-react` before any icon work. Not
> corrected on assumption, per the Stop-Loss Clause.

---

# Part VII — Motion

## 7.1 The Motion Budget — Expanded

Rev 1.0 capped motion at 300ms with `linear` or `ease-out` only, and prohibited
springs outright. **That ceiling is lifted.** Motion is now permitted to feel
physical, because a system that responds with plausible physics reads as
responsive rather than as decorated.

| Duration | Use |
|---|---|
| `100ms` | Immediate feedback — press, toggle |
| `200ms` | **Default.** Hover, focus, colour, elevation. |
| `300ms` | Popovers, dropdowns, tooltips, expand/collapse |
| `400ms` | Modals, drawers, page-level transitions |
| `500ms` | **Ceiling.** Onboarding and celebration only. |

**Easing:**

| Token | Curve | Use |
|---|---|---|
| `ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | **Default.** Entrances. |
| `ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | Movement between two on-screen states |
| `spring` | `cubic-bezier(0.34, 1.4, 0.64, 1)` | Modals, drawers, primary confirmations |

**Spring is permitted and rationed.** Its overshoot is deliberately modest —
`1.4`, not the `1.56` of a consumer app. **Maximum one spring-animated element
per interaction.** A screen where several things bounce simultaneously reads as
unserious, and this platform carries security findings and financial records.

## 7.2 Still Prohibited

- ❌ Any animation over 500ms
- ❌ Parallax and scroll-driven animation
- ❌ Auto-playing anything
- ❌ Looping ambient animation, except a single live-status indicator
- ❌ Animation on data-bearing surfaces during load — **skeletons may shimmer; numbers must not count up.** A figure that animates to its value is unreadable during the animation and briefly displays wrong numbers.

**Skeleton shimmer is now permitted** — a soft `surface-sunken` block with a
gentle sweep, replacing Rev 1.0's static block. It must still resolve into real
data or an honest empty state, never into placeholder content.

## 7.3 Reduced Motion — Mandatory

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

**The Topology view requires dedicated handling.** A global transition override
does not neutralise a continuous React Three Fiber scene. Under
`prefers-reduced-motion` it must disable auto-rotation and idle camera drift,
disable postprocessing, render a static frame responding only to direct input,
and offer a discoverable fallback to the 2D board.

**A user with a vestibular disorder must never be moved by a view they did not
choose to move.** This is a correctness requirement. The aesthetic pivot does not
touch it.

---

# Part VIII — Component Architecture

## 8.1 🔴 Standing Finding — `DP-FIND-13` *(carried forward, still open)*

`DashboardShell.tsx` threads a `dark` boolean into every child. `darkMode: "class"`
is configured and the class is already applied to `documentElement` — **the effect
already does the entire job.** The prop creates prop drilling, two sources of
truth, and imperative branching, which is precisely where hardcoded off-token
values such as `bg-zinc-50` entered the codebase.

**Ratified pattern:**

```tsx
// DashboardShell owns the toggle. Nothing below knows the theme exists.
useEffect(() => {
  document.documentElement.classList.toggle('dark', dark);
}, [dark]);

// Every component below — theme-agnostic, declarative.
<div className="bg-surface text-primary border border-border rounded-xl shadow">
```

**Note the improvement under Rev 2.0.** Because surfaces are now named by role and
resolve per mode via CSS variables, most components need **no `dark:` variant at
all** — `bg-surface` is correct in both modes. Rev 1.0's pattern still required
paired classes on every element. This is a genuine simplification the new token
architecture buys.

## 8.2 Component Taxonomy — Retained

```
components/
├── primitives/     # Card, Button, Input, Badge, Chip, Divider, Field, Sheet
├── patterns/       # TaskCard, StatusBadge, AssigneeAvatar, DepartmentTag
├── views/          # MissionBoard, Armory, ExecutiveVault, FinancialLedger
└── shell/          # DashboardShell, Sidebar, CommandPalette, ProfileModal
```

**The dependency rule is one-directional and absolute:**

```
shell → views → patterns → primitives
```

A primitive importing from `patterns/` is a build failure. Enforced by ESLint
`import/no-restricted-paths`. **Unchanged from Rev 1.0.**

## 8.3 The Primitive Set

Eight primitives. Every visual element is one of these or composed from them. New
primitives require Design Architecture sign-off.

| Primitive | Structure | Variants |
|---|---|---|
| `Card` | `rounded-xl bg-surface shadow p-5 border border-border` | `interactive` (hover lift), `flat` (no shadow), `glass` |
| `Button` | `rounded-lg h-10 px-4 font-medium shadow-sm transition-all duration-200` | `primary` (brand gradient, `shadow-brand`), `secondary` (`bg-surface`, border), `ghost`, `danger` |
| `Input` | `rounded-lg h-10 px-3.5 bg-surface-sunken border border-border` | `error` (`border-danger`), `with-icon` |
| `Badge` | `rounded-md px-2 h-6 text-caption font-medium` + soft tint fill | One per semantic token, plus `brand` and `neutral` |
| `Chip` | `rounded-full px-3 h-7 bg-surface-sunken text-body-sm` | `removable`, `selected` (brand tint) |
| `Divider` | `h-px bg-border` | `vertical` |
| `Field` | `Input` + `label` + optional `caption` helper/error | `required`, `disabled` |
| `Sheet` | `rounded-2xl` glass overlay + `shadow-xl` + focus trap | `modal`, `drawer`, `popover` |

**The primary button — reference implementation:**

```tsx
<button className="
  rounded-lg h-10 px-5 font-medium text-white
  bg-gradient-to-br from-brand-400 to-accent-600
  shadow-brand
  transition-all duration-200 ease-out
  hover:shadow-brand-lg hover:brightness-105
  active:brightness-95 active:scale-[0.98]
  focus-visible:outline-none focus-visible:ring-2
  focus-visible:ring-brand-400 focus-visible:ring-offset-2
  disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed
">
```

## 8.4 The Component Contract — Retained

Every component in `primitives/` and `patterns/` carries this header.

```tsx
/**
 * <ComponentName>
 *
 * LAYER:        primitives | patterns | views | shell
 * MODE:         DAYLIGHT + MIDNIGHT (theme-agnostic — role tokens resolve per mode)
 * RENDER:       'use client' | Server Component
 *
 * TOKENS CONSUMED:
 *   surface, border, text-primary, shadow, rounded-xl
 *   ⚠ NO arbitrary hex. NO off-scale spacing. NO raw Tailwind palette.
 *
 * ELEVATION:    <resting shadow token, and what it becomes on hover>
 * RADIUS:       <token, and confirmation it nests correctly inside its parent>
 *
 * TYPOGRAPHY:
 *   Inter/body for <human content>; JetBrains Mono/meta for <machine values>
 *
 * ACCESSIBILITY:
 *   Role: <role>
 *   Keyboard: <full interaction map>
 *   Focus: 2px brand ring, 2px offset
 *   Contrast: <measured ratio for every text/background pairing>
 *   Reduced motion: <behaviour>
 *   Glass: <if applicable — scrim strategy and no-backdrop-filter fallback>
 *
 * CONSTRAINTS:
 *   - <what this component must never do>
 */
```

## 8.5 Next.js Boundary Discipline — Retained

| Rule | Detail |
|---|---|
| **Server by default** | `'use client'` only where interactivity, browser API, or a hook requires it |
| **Push the boundary down** | A view is not marked client because one button inside it is. Extract the button. |
| **Never `server-only` in a client graph** | Anything importing `lib/supabase/admin.ts` is server-only, permanently |
| **Primitives are presentational** | No data fetching, no Server Action calls, no Supabase client |
| **Server Actions live in `app/actions/`** | Never colocated in a component file |

## 8.6 State Presentation — Retained Verbatim

Four states, all mandatory. **The aesthetic pivot changes their appearance, not
their honesty.**

| State | Rev 2.0 presentation |
|---|---|
| **Loading** | `surface-sunken` skeleton blocks matching the real content's geometry, with a gentle shimmer. Never a spinner on a data surface. |
| **Empty** | A `brand-100` illustrative icon, a heading stating precisely what does not exist — *No tasks assigned*, *No invoices on record* — and the primary action if one applies. **Never placeholder rows. Never sample data.** |
| **Error** | `danger-soft` surface, `border-danger`, `AlertOctagon`, plain-language message, retry action. Never a raw stack trace. |
| **Populated** | The component as designed. |

> **This is the UI Integrity Doctrine and it is not aesthetic.**
> `DashboardShell.tsx` initialises `dmThreads` and `auditLog` as empty arrays
> specifically to avoid mock content standing in for an absent backend. A
> friendlier interface must not become a less honest one.

---

# Part IX — Signature Interaction Patterns

## 9.1 Sequential Task Identifiers

Every task carries a permanent, human-memorable identifier — `DP-001`, `EX-042`.
It is the shared vocabulary of the firm.

| Property | Rev 2.0 |
|---|---|
| Face | JetBrains Mono, `meta` scale |
| **Treatment** | **`brand-50` tinted pill, `rounded-md`, `px-2 py-0.5`, `text-brand`, no border** |
| Format | Prefix, hyphen, zero-padded to three digits, uppercase |
| Placement | Top-left of every task card, first column of every table, drawer header |
| Interaction | Click to copy. Confirmation: the pill fills to `brand-100` for 200ms with a `Check` icon swap. |
| Immutability | Never reused, reassigned, or renumbered |
| Truncation | ❌ Never |

**Sequence integrity — retained verbatim from Rev 1.0.** `DP-BUG-02` records a
regression that minted `DP-588` against a live sequence at `DP-010`. **The UI must
never mint an ID.** Only the server assigns it. Optimistic creation renders the
pill as `DP-•••` in `text-tertiary` until the real value returns.

> A fabricated identifier is the interface asserting a fact the system has not
> established. The placeholder is honest; a guessed number is not. **This
> survives the pivot intact** — it was never an aesthetic rule.

## 9.2 The Expansion Drawer & Markdown Toolbar

| Property | Rev 2.0 |
|---|---|
| Width | `680px` desktop; full-width below `md` |
| Surface | `rounded-l-2xl` glass overlay, `shadow-xl`, 1px `border` |
| Scrim | `bg-slate-950/40 backdrop-blur-sm` behind |
| Entry | 400ms `spring` translate + fade |
| Dismiss | `Esc`, scrim click, or explicit close |
| Focus | Trapped while open; returns to the originating card |
| Header | ID pill · title (`heading`) · status badge · close (`rounded-full` ghost) |

**Markdown toolbar:** a single row of 18px outline icons — bold, italic,
strikethrough, H1/H2, lists, checklist, link, inline code, code block, quote,
divider. `rounded-lg` `surface-sunken` container, 40px tall, sticky. Every control
has a keyboard shortcut surfaced in its tooltip.

**Markdown source remains authoritative**, with a raw-source toggle always
available. ❌ No WYSIWYG abstraction that hides the source.

## 9.3 Figma Embeds

| Property | Rev 2.0 |
|---|---|
| Container | `rounded-xl`, `border border-border`, `bg-surface-sunken`, 16:9, `shadow` |
| Header | `meta` mono file name + "Open in Figma" with `ExternalLink` |
| Loading | §8.6 skeleton with shimmer |
| Failure | §8.6 error state with the raw URL exposed for manual access |
| Responsive | Collapses to a link card below `md` |

**Security requirements — unchanged, and not subject to design review:**

```tsx
<iframe
  src={figmaEmbedUrl}
  sandbox="allow-scripts allow-same-origin allow-popups"
  referrerPolicy="strict-origin-when-cross-origin"
  loading="lazy"
  allow=""
  title={`Figma embed: ${fileName}`}
/>
```

- [ ] URL **allowlisted** to `figma.com` embed paths, validated **server-side**. An unvalidated user-supplied `src` is an open redirect and a content-injection vector.
- [ ] `sandbox` present. Never omitted because "it broke the embed" — if it breaks, the URL is wrong.
- [ ] No credentials or session data in the URL.
- [ ] Client design files are **C-3** under `DP-SOP-EXEC-001` §6.1. An embed of client work in an internal task discloses it to everyone who can see that task.

---

# Part X — Accessibility

**Non-negotiable. WCAG 2.2 AA minimum; AAA on body text.**

Rev 1.0's high-contrast monochrome system was accessible almost by accident.
**Rev 2.0's is not, and will require active work to keep compliant.** Soft
neutrals, tinted surfaces, gradients, and frosted glass each introduce contrast
risk that a black-and-white system did not have. This section is correspondingly
stricter than its predecessor.

## 10.1 Measured Contrast

| Pair | Ratio | Standard |
|---|---|---|
| `text-primary` `#0F172A` on `surface` `#FFFFFF` | ~17.9:1 | AAA ✅ |
| `text-secondary` `#475569` on `surface` `#FFFFFF` | ~8.6:1 | AAA ✅ |
| `text-tertiary` `#64748B` on `surface` `#FFFFFF` | ~5.8:1 | AA ✅ — **body text prohibited** |
| `text-primary` `#F8FAFC` on `canvas` `#0B1220` | ~17.2:1 | AAA ✅ |
| `text-secondary` `#CBD5E1` on `surface` `#111A2B` | ~11.4:1 | AAA ✅ |
| `text-tertiary` `#94A3B8` on `surface` `#111A2B` | ~6.4:1 | AA ✅ — metadata only |
| `text-on-brand` `#FFFFFF` on `accent-600` `#2563EB` | ~4.8:1 | AA ✅ |
| `text-on-brand` `#FFFFFF` on `brand-400` `#22D3EE` | **~1.9:1** | 🔴 **FAILS** |

> ### 🔴 The Gradient Contrast Trap
>
> **White text is legible against the blue end of the signature gradient and
> illegible against the cyan end.** A gradient button with white text passes
> contrast on its right side and fails badly on its left.
>
> **Mandatory rule:** the gradient runs `135deg` from `brand-400` to
> `accent-600`, and **label text must sit within the lower-right 60% of the
> fill** — or the gradient must be reversed so the darker stop sits behind the
> text. For any button where this cannot be guaranteed, **use a solid
> `accent-600` fill instead of the gradient.**
>
> This is the single most likely accessibility regression in the new system.
> Every gradient-filled control carrying text is contrast-measured before merge.
> No exceptions, and no "it looks fine to me."

## 10.2 Contrast Over Glass — `H-5`

Contrast over a blurred backdrop is **not a fixed value.** It varies with whatever
happens to be behind the surface at that moment, which means it cannot be
measured once and signed off.

**Mandatory pattern — a solid scrim layer behind text:**

```tsx
<div className="rounded-2xl bg-white/70 backdrop-blur-xl border border-white/60 shadow-xl">
  {/* The glass is the CONTAINER treatment. Text sits on an opaque child. */}
  <div className="rounded-xl bg-surface p-5">
    <p className="text-body text-primary">Measurable, fixed, compliant contrast.</p>
  </div>
</div>
```

- [ ] Body text **never** sits directly on a `backdrop-blur` surface
- [ ] Contrast measured against the **scrim**, which is opaque and therefore fixed
- [ ] Headings and short labels on glass permitted **only** at ≥85% surface opacity, measured against the worst-case backdrop
- [ ] `@supports not (backdrop-filter: blur(1px))` resolves to an opaque surface

## 10.3 Focus

Focus is now a brand ring rather than Rev 1.0's hard outline.

```css
:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--canvas), 0 0 0 4px var(--brand-400);
}
```

- **`outline: none` without a replacement is a build failure.** No exceptions.
- The double ring — canvas-coloured inner, brand outer — keeps the indicator legible on any surface tone.
- Focus order follows visual order. No positive `tabIndex`.
- Modals, drawers, and the command palette trap focus and restore it on close.

## 10.4 The Four Hazards of This Register

| Hazard | Mitigation |
|---|---|
| **Gradient contrast** | §10.1. Measured on every gradient-filled control carrying text. |
| **Glass contrast** | §10.2. Scrim mandatory. |
| **Soft neutrals** | `text-tertiary` is metadata only, never body copy. Border tokens carry no meaning on their own. |
| **Colour-only status** | Every semantic colour pairs with a label **and** an icon. Retained verbatim from Rev 1.0. |

## 10.5 Semantics

- Landmarks: `<nav>`, `<main>`, `<aside>`. Never a `<div>` where an element exists.
- Heading levels sequential — no skipping for visual effect.
- Every icon-only control: `aria-label`.
- Every form control: an associated `<label>`.
- Live regions for async status; errors announced, not merely rendered.
- **Every drag-and-drop interaction has a keyboard-accessible equivalent.** The Kanban is not keyboard-operable by drag alone — the status control in the task drawer is mandatory, not a convenience.

---

# Part XI — Enforcement

## 11.1 Automated — The Design Gate

CI **Stage 2b**, between the lint and secret gates of `DP-SOP-ENG-001` §4.1.
**The rules have inverted. The gate has not weakened.**

```javascript
// eslint.config.js — Design Architecture rules, Rev 2.0
{
  rules: {
    'no-restricted-syntax': ['error',
      // H-1 — sharp corners on component roots
      { selector: "Literal[value=/\\brounded-none\\b/]",
        message: 'H-1: rounded-none is prohibited on component surfaces. Use the radius scale.' },
      // H-2 — hard offset shadows (the Rev 1.0 signature, now banned)
      { selector: "Literal[value=/shadow-\\[\\d+px_\\d+px_0px/]",
        message: 'H-2: Hard-offset shadows are withdrawn. Use the soft elevation scale.' },
      // H-3 — thick structural borders
      { selector: "Literal[value=/\\bborder-(2|4|8)\\b/]",
        message: 'H-3: Thick borders are withdrawn. Depth is carried by shadow and surface tone.' },
      // H-4 — palette discipline (RETAINED from Rev 1.0, unchanged)
      { selector: "Literal[value=/(bg|text|border|ring|from|to)-\\[#/]",
        message: 'H-4: Arbitrary hex prohibited. Use a named token.' },
      { selector: "Literal[value=/\\b(bg|text|border)-(zinc|slate|gray|neutral|stone)-\\d/]",
        message: 'H-4: Raw Tailwind palette prohibited. Use role tokens.' },
      // H-5 — text directly on a blurred backdrop
      { selector: "Literal[value=/backdrop-blur.*\\btext-(body|primary|secondary)\\b/]",
        message: 'H-5: Body text must sit on an opaque scrim, not on glass. See Part X.' },
      // Grid discipline (RETAINED)
      { selector: "Literal[value=/\\b(p|m|gap|space-[xy])-(7|9|11|13|14|15)\\b/]",
        message: '§5.4: Off-grid spacing. Use the 4px scale.' },
      // Gradient discipline
      { selector: "Literal[value=/bg-gradient-to-(?!br\\b)/]",
        message: '§3.2: The signature gradient runs 135deg only. Use bg-gradient-to-br.' },
    ],
    'import/no-restricted-paths': ['error', { zones: [
      { target: './components/primitives', from: './components/patterns' },
      { target: './components/primitives', from: './components/views' },
      { target: './components/patterns',   from: './components/views' },
    ]}],
  }
}
```

> **A note on structural enforcement.** Rev 1.0 could make its core rule true by
> construction — overriding `borderRadius` to `0px` globally meant a stray
> `rounded-lg` still rendered square. **Rev 2.0 cannot do that.** "Generous
> radius, correctly nested" and "soft, correctly-layered elevation" are judgement
> calls a config cannot enforce.
>
> **The design gate therefore carries more weight under Rev 2.0 than it did under
> Rev 1.0, and §11.2 review is no longer a formality.** This is the real
> engineering cost of the pivot and it is stated plainly rather than absorbed
> silently.

## 11.2 Manual — Design QA Checklist

Run against every PR touching a component.

**Depth & geometry**
- [ ] Radius from the scale; **child radius smaller than parent**
- [ ] No `rounded-none` on a component root
- [ ] Elevation from the shadow scale; no hard offsets
- [ ] Midnight surfaces carry the inner highlight
- [ ] Glass ≥70% opacity, ≥`backdrop-blur-xl`, solid fallback present
- [ ] No more than two glass layers in the stack
- [ ] No `backdrop-filter` on a scrolling list
- [ ] All spacing on the 4px grid

**Colour**
- [ ] Every colour resolves through a named token — zero arbitrary hex
- [ ] No raw Tailwind palette classes
- [ ] At most one signature gradient per viewport
- [ ] Gradient at `135deg`, two stops, no additional stops
- [ ] Every semantic colour paired with a label **and** an icon

**Typography**
- [ ] Machine values in JetBrains Mono; human language in Inter
- [ ] All type on the nine-step scale
- [ ] Weights 400/500/600/700; no italics
- [ ] One `display` per view; prose measure ≤68ch

**Component**
- [ ] Contract header present and accurate, including elevation and contrast
- [ ] Layer dependency rule respected
- [ ] Theme-agnostic — no new `dark` prop threading (`DP-FIND-13`)
- [ ] All four states implemented; empty state names what does not exist

**Accessibility**
- [ ] **Contrast measured for every new pairing — not estimated**
- [ ] **Gradient-filled controls with text: contrast measured at the light stop**
- [ ] Body text on an opaque scrim, never on glass
- [ ] `:focus-visible` ring present; no bare `outline: none`
- [ ] Icon-only controls have `aria-label`
- [ ] Semantic HTML mirrors visual hierarchy
- [ ] `prefers-reduced-motion` honoured; Topology view handled specifically
- [ ] Drag interactions have a keyboard equivalent

**Both modes**
- [ ] Verified in DAYLIGHT **and** MIDNIGHT
- [ ] No hardcoded theme values in either

## 11.3 Amendment

Amended only by Design Architecture with CTO approval. A pattern shipped without
amending this document is **drift**, and drift is remediated rather than ratified
retroactively.

---

# Appendix A — Ratified Tailwind Configuration

Replaces the current `tailwind.config.ts` in full. Note that `borderRadius` and
`boxShadow` now sit **inside `extend`** — Rev 1.0 replaced those scales to enforce
its absolutes structurally; Rev 2.0 extends them, because generous radius and
soft elevation are the defaults rather than prohibitions.

```typescript
import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        /* ── BRAND — the Digital Point mark, now load-bearing ───────────── */
        brand: {
          50:"#ECFEFF",100:"#CFFAFE",200:"#A5F3FC",300:"#67E8F9",400:"#22D3EE",
          500:"#06B6D4",600:"#0891B2",700:"#0E7490",800:"#155E75",900:"#164E63",
        },
        accent: {
          400:"#60A5FA",500:"#3B82F6",600:"#2563EB",700:"#1D4ED8",800:"#1E40AF",
        },

        /* ── ROLE TOKENS — resolve per mode via CSS variables (Appendix B).
             Named for ROLE, never for appearance or location. This is what
             lets most components drop their dark: variants entirely. ────── */
        canvas:            "rgb(var(--canvas) / <alpha-value>)",
        surface:           "rgb(var(--surface) / <alpha-value>)",
        "surface-sunken":  "rgb(var(--surface-sunken) / <alpha-value>)",
        "surface-raised":  "rgb(var(--surface-raised) / <alpha-value>)",
        "surface-overlay": "rgb(var(--surface-overlay) / <alpha-value>)",
        "surface-hover":   "rgb(var(--surface-hover) / <alpha-value>)",
        "surface-active":  "rgb(var(--surface-active) / <alpha-value>)",

        border:            "rgb(var(--border) / <alpha-value>)",
        "border-strong":   "rgb(var(--border-strong) / <alpha-value>)",
        "border-brand":    "rgb(var(--border-brand) / <alpha-value>)",

        primary:    "rgb(var(--text-primary) / <alpha-value>)",
        secondary:  "rgb(var(--text-secondary) / <alpha-value>)",
        tertiary:   "rgb(var(--text-tertiary) / <alpha-value>)",
        "on-brand": "rgb(var(--text-on-brand) / <alpha-value>)",

        /* ── SEMANTIC — base + soft tint. Never without a label AND icon. ─ */
        success:        "#10B981",
        "success-soft": "rgb(var(--success-soft) / <alpha-value>)",
        warning:        "#F59E0B",
        "warning-soft": "rgb(var(--warning-soft) / <alpha-value>)",
        danger:         "#F43F5E",
        "danger-soft":  "rgb(var(--danger-soft) / <alpha-value>)",
        info:           "#3B82F6",
        "info-soft":    "rgb(var(--info-soft) / <alpha-value>)",
      },

      /* ── RADIUS — generous by default. Child < parent. (§5.1) ────────── */
      borderRadius: {
        sm: "6px", md: "8px", lg: "12px", xl: "16px",
        "2xl": "20px", "3xl": "28px",
      },

      /* ── ELEVATION — soft, layered, cool-tinted. (§5.2) ──────────────── */
      boxShadow: {
        xs:  "0 1px 2px 0 rgb(15 23 42 / 0.05)",
        sm:  "0 1px 3px 0 rgb(15 23 42 / 0.07), 0 1px 2px -1px rgb(15 23 42 / 0.04)",
        DEFAULT: "0 4px 12px -2px rgb(15 23 42 / 0.08), 0 2px 6px -2px rgb(15 23 42 / 0.04)",
        md:  "0 8px 24px -4px rgb(15 23 42 / 0.10), 0 4px 10px -4px rgb(15 23 42 / 0.05)",
        lg:  "0 16px 40px -8px rgb(15 23 42 / 0.12), 0 6px 16px -6px rgb(15 23 42 / 0.06)",
        xl:  "0 24px 60px -12px rgb(15 23 42 / 0.16), 0 10px 24px -8px rgb(15 23 42 / 0.08)",
        // Brand glow — primary actions only
        brand:      "0 8px 24px -6px rgb(37 99 235 / 0.40)",
        "brand-lg": "0 12px 32px -8px rgb(37 99 235 / 0.50)",
        // MIDNIGHT requires this on every elevated surface — shadow alone
        // reads weakly on dark grounds. Not optional. (§5.2)
        highlight: "inset 0 1px 0 0 rgb(255 255 255 / 0.06)",
        none: "none",
      },

      backdropBlur: { xs: "2px", sm: "4px", md: "12px", lg: "16px", xl: "24px", "2xl": "40px" },

      fontFamily: {
        // DP-FIND-07 remediation. Variables from next/font — Appendix C.
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "ui-monospace", "monospace"],
      },

      /* ── TYPE — softened leading, neutralised tracking. (§4.4) ───────── */
      fontSize: {
        display:    ["36px", { lineHeight: "44px", letterSpacing: "-0.02em",  fontWeight: "700" }],
        title:      ["28px", { lineHeight: "36px", letterSpacing: "-0.015em", fontWeight: "700" }],
        heading:    ["20px", { lineHeight: "30px", letterSpacing: "-0.01em",  fontWeight: "600" }],
        subheading: ["17px", { lineHeight: "26px", letterSpacing: "-0.005em", fontWeight: "600" }],
        body:       ["15px", { lineHeight: "24px" }],
        "body-sm":  ["13px", { lineHeight: "20px" }],
        label:      ["13px", { lineHeight: "18px", fontWeight: "500" }],
        meta:       ["12px", { lineHeight: "18px" }],
        caption:    ["12px", { lineHeight: "16px" }],
      },

      transitionTimingFunction: {
        "ease-out":    "cubic-bezier(0.16, 1, 0.3, 1)",
        "ease-in-out": "cubic-bezier(0.65, 0, 0.35, 1)",
        // Deliberately modest overshoot — 1.4, not a consumer app's 1.56.
        // One spring-animated element per interaction. (§7.1)
        spring:        "cubic-bezier(0.34, 1.4, 0.64, 1)",
      },

      transitionDuration: { 100:"100ms",200:"200ms",300:"300ms",400:"400ms",500:"500ms" },

      backgroundImage: {
        // THE signature gradient. 135deg, two stops, no variants. (§3.2)
        "brand-gradient": "linear-gradient(135deg, #22D3EE 0%, #2563EB 100%)",
      },

      maxWidth: { prose: "68ch" },
    },
  },
  plugins: [],
};

export default config;
```

---

# Appendix B — Global Stylesheet

```css
/* app/globals.css */
@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  /* DAYLIGHT — default mode (Ruling 3) */
  :root {
    --canvas: 248 250 252;
    --surface: 255 255 255;
    --surface-sunken: 241 245 249;
    --surface-raised: 255 255 255;
    --surface-overlay: 255 255 255;
    --surface-hover: 248 250 252;
    --surface-active: 241 245 249;

    --border: 226 232 240;
    --border-strong: 203 213 225;
    --border-brand: 165 243 252;

    --text-primary: 15 23 42;
    --text-secondary: 71 85 105;
    --text-tertiary: 100 116 139;
    --text-on-brand: 255 255 255;

    --success-soft: 236 253 245;
    --warning-soft: 255 251 235;
    --danger-soft: 255 241 242;
    --info-soft: 239 246 255;
  }

  /* MIDNIGHT — opt-in. Blue-slate warmth, never pure black. (§2.2) */
  .dark {
    --canvas: 11 18 32;
    --surface: 17 26 43;
    --surface-sunken: 14 22 38;
    --surface-raised: 22 33 53;
    --surface-overlay: 29 42 64;
    --surface-hover: 26 36 56;
    --surface-active: 34 49 74;

    --border: 255 255 255;          /* consumed at low alpha — border/[0.08] */
    --border-strong: 255 255 255;   /* border-strong/[0.14] */
    --border-brand: 34 211 238;

    --text-primary: 248 250 252;
    --text-secondary: 203 213 225;
    --text-tertiary: 148 163 184;
    --text-on-brand: 255 255 255;

    --success-soft: 6 40 30;
    --warning-soft: 46 33 8;
    --danger-soft: 48 16 22;
    --info-soft: 15 28 54;
  }

  html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }

  body {
    @apply bg-canvas text-primary font-sans text-body;
  }

  /* Brand focus ring — double, so it reads on any surface tone. (§10.3) */
  :focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px rgb(var(--canvas)), 0 0 0 4px #22D3EE;
  }

  .font-mono { font-variant-numeric: tabular-nums; }

  /* G-5 — mandatory opaque fallback where backdrop-filter is unsupported. */
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .backdrop-blur-xl,
    .backdrop-blur-lg,
    .backdrop-blur-md { background-color: rgb(var(--surface-overlay)) !important; }
  }

  /* §7.3 — mandatory. Does NOT neutralise the R3F Topology view, which
     requires the dedicated handling specified in Part VII. */
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
}
```

---

# Appendix C — Font Loading

`next/font` self-hosts at build time, removing a third-party request per page load
(a `DP-SOP-EXEC-001` supply-chain surface) and eliminating layout shift.

```tsx
// app/layout.tsx
import { Inter, JetBrains_Mono } from 'next/font/google';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  weight: ['400', '500'],
  display: 'swap',
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // No `dark` class — DAYLIGHT is the default under Ruling 3.
    // DashboardShell applies `.dark` when the user opts in.
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
```

> ⚠️ **Behavioural change.** Under Rev 1.0, `<html className="dark">` matched
> `DashboardShell`'s `useState(true)`. Under Rev 2.0 the default is light, so
> `DashboardShell`'s initial theme state must flip to `false` or the first paint
> will disagree with the shell. **In scope for the migration sprint.**

---

# Appendix D — Token Migration Map

| Rev 1.0 | Rev 2.0 | Notes |
|---|---|---|
| `ink-void` `#000000` | `canvas` (Midnight) `#0B1220` | No pure black anywhere |
| `ink-050` | `canvas` | Role-named |
| `ink-100` | `surface-sunken` (Midnight) | |
| `ink-200` | `surface` (Midnight) | |
| `ink-300` | `surface-raised` (Midnight) | |
| `ink-400` | `surface-sunken` | |
| `ink-500` | `surface-hover` | |
| `ink-600` | `surface-active` | |
| `concrete-ground` | `canvas` (Daylight) | `#E4E4E2` → `#F8FAFC`, cooler |
| `concrete-raised` | `surface` (Daylight) | Now pure white |
| `concrete-line` | `border` | |
| `line-structural` | `border` | 2px → 1px |
| `line-emphasis` | `border-strong` | No longer white |
| `text-primary/secondary/tertiary` | `primary` / `secondary` / `tertiary` | Prefix dropped |
| `signal-critical` | `danger` | `#EF4444` → `#F43F5E` |
| `signal-warning` | `warning` | Unchanged |
| `signal-nominal` | `success` | `#22C55E` → `#10B981` |
| `signal-active` | `info` | Unchanged |
| `shadow-brutal*` | `shadow` / `shadow-md` / `shadow-lg` | Geometry inverted |
| `rounded-none` everywhere | radius scale per role | |
| `border-2` / `border-4` | `border` (1px) + shadow | |
| `micro` type step | `label` / `caption` | Uppercase convention retired |

## Migration Debt — `DP-FIND-39`

> **This is the second complete token migration within Phase 3–4**, following the
> Rev 1.0 consolidation that was itself never completed. The codebase currently
> contains **three generations** of token naming: original `bg*` location-named
> tokens, Rev 1.0 `ink-*`/`concrete-*`, and now Rev 2.0 role tokens.
>
> **Recommendation:** migrate directly from the original `bg*` tokens to Rev 2.0
> role tokens, skipping the Rev 1.0 layer entirely, since the Rev 1.0 migration
> was never executed. This avoids doing the work twice.
>
> Per `DP-SOP-ENG-001` F-5 (no wholesale rewrites), this is a **dedicated sprint
> with an explicit file list**, never folded into feature work. Transitional
> aliases may be retained for one sprint and are then deleted — they are deleted,
> not allowed to persist.

---

# Appendix E — Findings Register Delta

| ID | Finding | Rev 2.0 status | Owner |
|---|---|---|---|
| `DP-FIND-07` | No `fontFamily` tokens — mandated type stack not in effect | 🟠 **Open, carried forward** | Kenneth |
| `DP-FIND-13` | `dark` prop threading | 🟡 **Open** — partially simplified by role tokens | Kenneth |
| `DP-FIND-14` | `lucide-react ^1.24.0` possible phantom version | 🟡 **Open, carried forward** | Rodney |
| `DP-FIND-15` | Logo assets carry legacy gradient | ✅ **WITHDRAWN** — gradient sanctioned by Ruling 1 | — |
| `DP-FIND-16` | Hardcoded off-token values in `DashboardShell.tsx` | 🟢 **Open** — remapped to Rev 2.0 tokens | Kenneth |
| **`DP-FIND-37`** | **`backdrop-filter` performance and support unverified across the fleet** — no `@supports` fallback exists today; unmeasured frame cost | 🟠 **New** | Rodney |
| **`DP-FIND-38`** | **Contrast over gradient fills and glass surfaces unmeasured** — white on `brand-400` is ~1.9:1 and fails outright | 🔴 **New — Critical** | Kenneth |
| **`DP-FIND-39`** | **Three generations of token naming coexist; two migrations pending** | 🟠 **New** | Kenneth |
| **`DP-FIND-40`** | **`DashboardShell` initial theme state contradicts Daylight default** — first paint will disagree with the shell | 🟡 **New** | Rodney |

**Waivers:** `DP-WAIVER-01` **dissolved** (Ruling 2). `DP-WAIVER-02` **dissolved**
(Ruling 4). **No active design waivers.**

> **`DP-FIND-38` is the one to action first.** Every other item on this list is
> housekeeping. A gradient-filled primary button with white text at 1.9:1
> contrast is an accessibility failure shipped on the most-used control in the
> product, and it is the direct and predictable consequence of the pivot. It is
> not an argument against the pivot — it is the work the pivot creates, and it is
> entirely tractable.

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Design Architecture | Initial issue. Material Honesty doctrine, Obsidian/Concrete modes, ink elevation scale, monochrome identity. |
| **2.0** | **2026-08-04** | **Design Architecture, under Executive Directive** | **Complete rewrite. Withdraws Material Honesty in favour of the Humanist Depth doctrine. Reverses all four Rev 1.0 rulings: gradient identity sanctioned, colour restored to chrome, Daylight promoted to default, document palette unified. Replaces the radius, shadow, surface, and type scales in full. Adds frosted-glass system and its accessibility constraints. Retains the component taxonomy, contracts, data-state honesty, and CI gates unchanged in force. Registers `DP-FIND-37` → `-40`; withdraws `DP-FIND-15`; dissolves both waivers.** |

**Related documents**

- `DP-SOP-ENG-001` — Next.js Production Deployment Runbook *(parent)*
- `DP-SOP-EXEC-001` — Cyber Intelligence & Incident Response Protocol
- `DP-SOP-DAT-001` — Data Modernization & BI Protocol *(dashboard presentation)*
- `DP-SOP-PR-001` — Crisis Communication & Public Release Flow
- `DP-SEC-TM-001` Rev 2.0 — STRIDE Threat Assessment

---

*Digital Point — Depth with intent. Colour with meaning. Warmth without compromise.*
