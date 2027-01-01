# SocialGuard Design System — MASTER Specification

> Established under the **UI/UX Pro Max** design-intelligence workflow and strict **Anti-AI-Slop** discipline.
> Every UI token, component, layout, and brand asset in `@socialguard/web` derives from this contract.

---

## 1. Brand Identity & Aesthetic Direction

- **Product**: SocialGuard — Multi-Tenant Social Media Operations Platform engineered with Zero-Trust Application Security and Controlled MCP AI Agents.
- **Aesthetic**: **Swiss-Precision Editorial Security Console**. Architectural daylight surfaces, crisp 1px hairlines, warm stone-and-paper canvas, deep obsidian navigation chrome, and deep institutional emerald-pine brand authority.
- **Anti-AI-Slop Guardrails (Hard Bans)**:
  - No default Tailwind `indigo-*` or generic purple/blue gradients.
  - No floating neon glows, glassmorphism blobs, or dark-hacker cliches.
  - No `Sparkles` (`✨`) icons anywhere in the product; use technical icons (`Bot`, `Cpu`, `ShieldCheck`, `KeyRound`, `Terminal`).
  - No emoji used as UI icons.
  - No generic placeholder Lucide `<Shield />`-in-a-box logo; always use the custom geometric `<SocialGuardMark />` / `<SocialGuardLogo />`.
  - No centered cookie-cutter 3-column bento feature grids on marketing surfaces.
  - No hover transitions that cause layout shifts (`width`/`height` changes); use color, border, and opacity transitions (`150ms–200ms`).

---

## 2. Color System (Semantic Tokens & WCAG Contrast)

| Role | Token / Value | Hex | Usage & Contrast |
| --- | --- | --- | --- |
| Canvas Background | `--background` (`40 18% 96%`) | `#F7F6F3` | Primary warm-stone application canvas |
| Surface / Card | `--card` (`0 0% 100%`) | `#FFFFFF` | Elevated content cards, forms, tables |
| Subtle Surface | `--muted` (`38 16% 93%`) | `#F1EFEA` | Table headers, inset summaries, tab track |
| Primary Ink | `--foreground` (`40 6% 8%`) | `#141413` | Headings, primary data (>15:1 on canvas) |
| Secondary Ink | `#57554F` | `#57554F` | Descriptions, secondary copy (>6.8:1 AAA) |
| Muted Ink | `--muted-foreground` (`40 4% 43%`) | `#716E67` | Metadata, helper text (>4.7:1 AA) |
| Hairline Border | `--border` (`38 13% 88%`) | `#E5E2DC` | Crisp 1px card, table, and divider borders |
| Brand Primary (Vault Pine) | `--primary` (`168 72% 21%`) | `#0F5C4D` | Primary actions, active accents (7.9:1 on white) |
| Brand Primary Hover | `#0B463B` | `#0B463B` | Hover/active state for Vault Pine controls |
| Brand Accent Tint | `--accent` (`160 36% 94%`) | `#EAF3F0` | Subtle brand callouts, active highlights |
| Obsidian Chrome | `--rail` | `#151615` | Fixed dashboard navigation rail & auth split panel |
| Rail Signal Mint | `#2DD4A8` | `#2DD4A8` | Active nav left accent bar & live verified node |
| Semantic Success | `#157F56` / bg `#ECF8F2` | `#157F56` | Verified audit chain, connected, allowed |
| Semantic Warning | `#B45309` / bg `#FEF6E7` | `#B45309` | Pending AI approval, paused, medium risk |
| Semantic Destructive | `#B91C1C` / bg `#FDF2F2` | `#B91C1C` | Denied, revoked, critical alert, delete |

### Chart Series Palette (Colorblind-Conscious, Editorial)
- **Series 1 (Primary / Impressions / Likes / Success Auth)**: `#0F5C4D` (Vault Pine)
- **Series 2 (Secondary / Engagements / Reach / Comments)**: `#C47B2B` (Burnished Ochre)
- **Series 3 (Tertiary / Shares)**: `#3B6E8C` (Steel Slate)
- **Series 4 (Alert / Failed Auth)**: `#C23838` (Signal Crimson)

---

## 3. Typography (100% Self-Hosted, Strict CSP Compliant)

- **UI & Display Sans**: `IBM Plex Sans` (`@fontsource/ibm-plex-sans`: weights `400`, `500`, `600`, `700`)
- **Technical & Telemetry Mono**: `IBM Plex Mono` (`@fontsource/ibm-plex-mono`: weights `400`, `500`, `600`)
- **CSP Safety**: Bundled locally into `/_next/static/media/` — zero external font CDN calls, fully compliant with `font-src 'self' data:`.
- **Hierarchy & Numerals**:
  - Page H1: `text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-foreground`
  - KPI Numerals: `text-[26px] sm:text-[28px] font-semibold tracking-[-0.02em] tabular-nums`
  - Table headers & eyebrow labels: `text-[11px] font-semibold uppercase tracking-[0.06em]`
  - Monospace identifiers (handles, slugs, OAuth scopes, SHA-256 hashes, API prefixes): `font-mono text-[12px]`
  - Always apply `tabular-nums` on numerical data, KPIs, counters, and metric columns.

---

## 4. Brand Logo Construction

- **Mark (`<SocialGuardMark />`)**: Constructed on an exact `40×40` viewBox grid.
  - Chamfered architectural keystone shield silhouette representing strict tenant boundary.
  - Two-tone flat architectural facet (`#0F5C4D` base + `#177563` upper-right bevel facet — no tacky gradients).
  - Interior interlocking dual-node "S" / broadcast-gate monogram in warm white (`#F7F6F3`), accented by a `#2DD4A8` verified signal node.
- **Wordmark (`<SocialGuardLogo />`)**: `Social` (`font-semibold`) + `Guard` (`font-normal` / tonal contrast) with tight tracking `-0.025em`, never generic rainbow gradient text.
- **Assets**:
  - React component: `apps/web/src/components/brand-logo.tsx`
  - Favicon: `apps/web/src/app/icon.svg`
  - Standalone vectors: `apps/web/public/brand/socialguard-mark.svg` and `apps/web/public/brand/socialguard-logo.svg`

---

## 5. Layout, Elevation & Accessibility Checklist

- **Radius Scale**: Cards `8px` (`rounded-lg`), controls/inputs/buttons `6px` (`rounded-md`), micro badges `4px` (`rounded`).
- **Elevation**: Flat architectural borders (`border-[#E5E2DC]`) with whisper shadow `0 1px 2px rgba(20,20,19,0.03)` on cards and `0 10px 30px -12px rgba(20,20,19,0.16)` on modals/popovers.
- **Accessibility**:
  - WCAG AA/AAA text contrast across all states (light canvas & dark rail).
  - Visible keyboard `focus-visible:ring-2` rings on every interactive control.
  - Explicit `aria-label` on all icon-only buttons, selects, and navigation landmarks.
  - Consistent loading skeletons, empty states, RBAC permission notices, and error banners with retry.
