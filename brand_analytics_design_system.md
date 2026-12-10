---
name: "Brand Analytics — Design System"
description: "Calm, analytical, high-density performance-marketing tracking platform inspired by Linear, Stripe Dashboard, and Vercel."
---

## Overview

Brand Analytics is a multi-tenant performance-marketing tracking platform built for affiliate and CPA network operators managing offers, publishers, clicks, conversions, reports, and payouts. The interface is refined, layered, high-contrast, and trustworthy—designed for long analytical sessions with rich visual hierarchy.

The visual language pairs cool off-white and subtle gradient surfaces with a deep indigo primary accent (`#4338CA` in light mode, `#818CF8` in dark mode) and secondary accents in violet (`#7C3AED`), teal (`#0D9488`), and amber (`#D97706`) for KPI chips, charts, avatars, and status highlights. Light mode is the primary workspace, paired with a deliberate dark mode built on deep midnight navy and charcoal surfaces.

## Colors

The palette pairs cool off-white (`#F6F7FB`), crisp white cards (`#FFFFFF`), and slate borders (`#E2E8F0`) with a deep indigo primary accent (`#4338CA` in light mode, `#818CF8` in dark mode) and secondary accents in violet, teal, amber, and blue. Hero KPI cards use an indigo-to-violet gradient with white text, while standard cards stay white with colored icon chips.

- **Primary (`#4338CA` light / `#818CF8` dark):** Deep indigo for primary actions, active navigation, chart lines, and hero KPI gradients.
- **Secondary Accents:** Violet (`#7C3AED`), teal (`#0D9488`), amber (`#D97706`), and blue (`#2563EB`) for KPI icon chips, chart legends, progress rings, and initials avatars.
- **Status Pills:** Intuitive, accessible status colors with clean tinted backgrounds and high-contrast foreground text in both light and dark modes.

```yaml
colors:
  light:
    primary: "#4338CA"
    on-primary: "#FFFFFF"
    primary-container: "#EEF2FF"
    on-primary-container: "#312E81"
    violet: "#7C3AED"
    violet-container: "#F5F3FF"
    on-violet-container: "#5B21B6"
    teal: "#0D9488"
    teal-container: "#F0FDFA"
    on-teal-container: "#115E59"
    amber: "#D97706"
    amber-container: "#FFFBEB"
    on-amber-container: "#92400E"
    blue: "#2563EB"
    blue-container: "#EFF6FF"
    on-blue-container: "#1E40AF"
    background: "#F6F7FB"
    on-background: "#0F172A"
    surface: "#FFFFFF"
    on-surface: "#0F172A"
    surface-container-low: "#F1F5F9"
    surface-container: "#E8ECF4"
    surface-container-high: "#DCE2EE"
    on-surface-variant: "#475569"
    outline: "#64748B"
    outline-variant: "#E2E8F0"
    status-active-bg: "#ECFDF5"
    status-active-text: "#065F46"
    status-paused-bg: "#F1F5F9"
    status-paused-text: "#475569"
    status-pending-bg: "#FFFBEB"
    status-pending-text: "#92400E"
    status-error-bg: "#FEF2F2"
    status-error-text: "#991B1B"
    status-info-bg: "#EEF2FF"
    status-info-text: "#3730A3"
  dark:
    primary: "#818CF8"
    on-primary: "#0F172A"
    primary-container: "#312E81"
    on-primary-container: "#E0E7FF"
    violet: "#A78BFA"
    violet-container: "#2E1065"
    on-violet-container: "#EDE9FE"
    teal: "#2DD4BF"
    teal-container: "#134E4A"
    on-teal-container: "#CCFBF1"
    amber: "#FBBF24"
    amber-container: "#451A03"
    on-amber-container: "#FEF3C7"
    blue: "#60A5FA"
    blue-container: "#1E3A8A"
    on-blue-container: "#DBEAFE"
    background: "#0B0F19"
    on-background: "#F1F5F9"
    surface: "#121826"
    on-surface: "#F1F5F9"
    surface-container-low: "#0F1420"
    surface-container: "#1A2234"
    surface-container-high: "#252F47"
    on-surface-variant: "#94A3B8"
    outline: "#64748B"
    outline-variant: "#1E293B"
    status-active-bg: "#064E3B"
    status-active-text: "#6EE7B7"
    status-paused-bg: "#1E293B"
    status-paused-text: "#CBD5E1"
    status-pending-bg: "#451A03"
    status-pending-text: "#FCD34D"
    status-error-bg: "#450A0A"
    status-error-text: "#FCA5A5"
    status-info-bg: "#312E81"
    status-info-text: "#C7D2FE"
```

## Typography

**Plus Jakarta Sans** is used for display headings (`headline-lg`, `headline-md`, `headline-sm`) and bold large KPI numbers (`32px`, `kpi-value`), giving strong visual hierarchy. **Inter** is used for UI body copy (`14px`), labels, and dense data tables (`12px`). **Source Code Pro** is used for click IDs, tracking URLs, postback macros, and keyboard shortcut badges (`Ctrl K`). All numeric figures, KPIs, percentages, deltas, and table columns enforce `tabular-nums` (`font-variant-numeric: tabular-nums`) and right-alignment in tables.

```yaml
typography:
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.025em
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: -0.01em
  kpi-value:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.03em
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.02em
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
  mono-xs:
    fontFamily: "Source Code Pro"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first (`1440px` target viewport) application shell with a collapsible left sidebar (`232px` expanded, `64px` collapsed) and a `56px` sticky top bar. Main content sits in a fluid grid with generous whitespace (`24px` page padding, `20px`–`24px` grid gaps) around `8px`–`12px`-radius cards, while internal table density defaults to Compact (`36px` row height, `12px` text).

All directional spacing and alignment use CSS logical properties (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`) so the entire layout flips cleanly to `dir="rtl"` for Urdu localization.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 20px
  gutter-2xl: 24px
  section: 32px
```

## Elevation & Depth

Soft layered shadows on cards (`0 1px 2px rgba(15,23,42,0.04), 0 4px 12px rgba(15,23,42,0.03)`) paired with `1px` borders create subtle depth over a gentle gradient page background and sidebar. The sticky top bar uses a translucent glass surface (`backdrop-blur-md`). Interactive cards lift slightly on hover (`-translate-y-0.5`), and floating popovers or command palettes use crisp elevated shadows.

## Shapes

Restrained, architectural corner radii: `8px` (`DEFAULT`) and `12px` (`lg`) on cards and panels, `6px` (`md`) on buttons, inputs, and sidebar nav items, `4px` (`sm`) on keyboard shortcut badges and table checkboxes, and `9999px` (`full`) on pill-shaped tabs, status pills, icon chips, and user avatars.

```yaml
rounded:
  sm: 4px
  md: 6px
  DEFAULT: 8px
  lg: 12px
  full: 9999px
```

## Motion & Micro-interaction

Fast, quiet, and tactile. Hover states on table rows, buttons, and sidebar links resolve in `100ms`, and cards lift subtly on hover. Focus rings use a crisp `2px` indigo ring. Drawers and popovers enter in `180ms` with ease-out deceleration. An animated live-dot pulses on the live streaming click feed.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 120ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, analytical, and operational. No marketing buzzwords, no exclamation marks.
- **Capitalisation:** Sentence case for headings, buttons, table headers, and nav labels (`Add offer`, `Conversion rate`, `Live click feed`).
- **Numbers & Currency:** USD (`$12,480.50` or `$12.48k` in compact charts), percentages to two decimals (`3.42%`), deltas with directional arrows (`+12.4%`, `-2.1%`), and explicit timezone indicators (`UTC-5 EST` / `America/New_York`).
- **Empty & Error States:** State what is missing and offer one clear action (`No conversions in this range — adjust date filter`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
