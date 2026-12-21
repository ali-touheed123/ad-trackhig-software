# Afflooper Live Parity Audit & Task Checklist

**Audited Live:** `https://hadi.afflooper.com` (`admin`, `publisher` = Zamam admin, `sub-publisher` = Rubaisha)  
**Target:** `https://www.hadicpanetwork.com/app` & `/partner` (`d:\stitch_performance_marketing_tracking_platform`)  
**Date:** 2026-12-22

---

## Executive Summary
`hadi.afflooper.com` khud upgrade ho chuka hai — ab purana Vuexy Bootstrap 4 nahi, balki naya dark/light React/Inertia panel hai with **Jump to… (`Ctrl+K`)**, **6-step Offer Wizard**, aur clean filterable tables.

- **Admin Panel (`/admin/*`):** Dashboard, Publishers, Domains, Networks, Offers (6-step wizard), Reports (Clicks, Conversions, Networks, Offers, Publishers, Publisher activity), Notifications, Billing/Payments, Customize, Profile. *(AffPower excluded by user decision.)*
- **Publisher Panel (`/publisher/*`):** Dashboard, Sub-publishers (with `Add sub-publisher` + `Log in as` + active toggle), Offers (`Copy link`, `View`), Clicks report, Conversions report, Offer report, Sub-publisher report, Account/Profile (Name, Email, Postback URL, Password).
- **Sub-publisher Panel:** Same simplified `/publisher/*` layout scoped to their own clicks/conversions/offers without sub-publisher management.

---

## Part A: Detailed Live Comparison (`hadi.afflooper.com` vs `hadicpanetwork.com/app`)

### 1. Sidebar & Navigation
| Live `hadi.afflooper.com` | Hamara `/app` (`OperatorLayout.tsx`) | Gap |
|---|---|---|
| **Dashboard** | **Overview** (`/app`) | Same |
| **Publishers** | **Publishers** (`/app/publishers`) | Same |
| **Domains** *(alag sidebar link!)* | **Sidebar me MISSING!** (`/app/domains` route hai, lekin sidebar me nahi — `Traffic → Domains` tab me chhupa hai) | Domains ko sidebar me laana hai |
| **Networks** | **Networks** (`/app/networks`) | Same |
| **Offers** | **Offers** (`/app/offers`) | Same |
| **Clicks** (`/admin/report-clicks`) | `Traffic → Clicks Log` | Same (bas alag sidebar link nahi) |
| **Conversions** (`/admin/report-conversions`) | `Traffic → Conversion Review` | Same |
| **Networks / Offers / Publishers Reports** *(3 alag links)* | **Reports** (`/app/reports`) | Hamara 1 unified Report Builder hai |
| **Publisher activity** (`/admin/publisher-activity`) | `Publishers → Activity` tab | Added |
| **Notifications** (`/admin/notification`) | Sidebar me MISSING (sirf `Ctrl+K` / Bell me hai) | Direct sidebar link add karna hai |
| **Billing** (`/admin/payment`) | **Finance** (`/app/finance`) | Hamara zyada advanced hai (Ledger + Payouts + Invoices + TID/Bank) |
| **Customize** (`/admin/customize`) | **Settings** (`/app/settings`) | Hamara zyada advanced hai (10 tabs) |
| **AffPower** (`Overview`, `Devices & keys`, `Subscription`) | *Excluded* | Excluded per user |

### 2. Offer Create / Edit (`Create Offer` vs `/admin/offer/create`)
Live Afflooper me **6-step Wizard** hai:
1. **Step 1 — Basics:** `Offer name`, `Tracking domain`, `Network`, `Payout (Optional)`
2. **Step 2 — Targeting:**
   - `Countries` (multi-select)
   - `Devices` (`Desktop`, `Android`, `iOS`, `Tablet` toggle buttons) → **HAMARE UI ME MISSING!**
   - `Days` (`Mon`–`Sun` + `Every day` / `Weekdays` / `Weekends` shortcuts) → **HAMARE UI ME MISSING!**
   - `Timezone` (e.g. `Asia/Karachi`, 400+ options) → **HAMARE UI ME MISSING!**
   - `Expires` (Date picker + `Never expires` toggle) → **HAMARE UI ME MISSING!**
3. **Step 3 — Landing pages:** `Desktop`, `Android`, `iOS`, `Tablet` URL textareas (saamne dikhte hain). Hamare me Default URL + `Override per device` checkbox hai.
4. **Step 4 — Publishers:** `Publishers` multi-select + `Referrer` (`Direct`, `Facebook`, `Google`, `Youtube`) + UTM params.
5. **Step 5 — Click rules (4 Switches):**
   - `Proxy check` (check every click with fraud provider) → **HAMARE OFFER UI ME MISSING!**
   - `HTTPS` (send visitors over HTTPS) → **HAMARE OFFER UI ME MISSING!**
   - `Allow Snapchat browser` → **HAMARE OFFER UI ME MISSING!**
   - `Unique clicks` (one click per visitor & offer) → **HAMARE OFFER UI ME MISSING!**
6. **Step 6 — Caps:** `Daily`, `Weekly`, `Monthly`, `Total`.

> **Note:** Hamare `OfferFormPage.tsx` me Revenue/Payout abhi **minor units / paisa** me maang raha hai, jabke Afflooper me seedha `0.00` normal amount hoti hai.

### 3. Clicks & Conversions (`/admin/report-clicks` & `/admin/report-conversions` vs `ClicksLogPage.tsx`)
- **Live Afflooper Filters (7 dropdowns + Search + Export CSV):**
  - Search (`ID, IP, location, device…`)
  - Date preset (`Today`, `Yesterday`, `This Week`, `Last Week`, `This Month`, `Last Month`, `All time`, `Custom`)
  - `Offer`, `Publisher`, `Network`, `Country`, `Device`, `Status`
  - `Export CSV` button
- **Hamara `ClicksLogPage.tsx`:** Sirf `Search click ID` + `Status` dropdown hai. `Offer`, `Publisher`, `Network`, `Country`, `Device` dropdown filters aur `Export CSV` missing hain.

### 4. Reports (`/admin/report-networks`, `/report-offers`, `/report-publishers` vs `ReportsPage.tsx`)
- **Live Afflooper:** Har report table me **`Approved` | `Unchecked` | `Total` | `Share`** ke alag columns hain + `Export CSV`.
- **Hamara `ReportsPage.tsx`:** Sirf total `Conversions` dikhata hai — **`Approved` vs `Unchecked (Pending)`** alag columns nahi hain.

### 5. Publishers (`/admin/publisher/create` vs `PublishersPage.tsx`)
- **Live Afflooper:**
  - `Add publisher` me admin khud **`Password`** set karta hai + `Type` (`Publisher` / `Sub-publisher`) + `Offers` multi-select + `Postback URL`.
  - Table me **Active toggle switch** har row par hai + `Log in as` button.
- **Hamara:** Admin password set nahi kar sakta, sirf **Invite email** bhejta hai.

### 6. Dashboard (`/admin/dashboard` vs `OverviewPage.tsx`)
- **Live Afflooper:**
  - `Latest clicks` aur `Latest conversions` cards (`All →`)
  - `Offers` aur `Publishers` mini tables with inline search (`Name or ID…`)
- **Hamara:** KPIs + Trend Chart + Top Offers + Top Publishers + Alerts (inline search nahi hai).

### 7. Live Data Gap
- Live `hadi.afflooper.com` par abhi **2 active Domains** (`everquote.xyz`, `getmyfreequote.xyz`), **307+ Networks**, **980+ Offers** (`PaydaySOS #9599` waghera), aur **3 Publishers** (`Zamam admin`, `Noor`, `clicks`) hain — jabke hamare `HadiCPA` (`TEN-101`) me **0** hain, isliye `Create Offer` me `Select domain...` aur `Select network...` khaali dikh rahe the.

---

## Part B: Actionable Task Checklist

### 1. Sidebar & Navigation (`apps/web/src/layouts/`)
- [x] **Admin Sidebar (`OperatorLayout.tsx`):** Add **Domains** (`/app/domains`) as a top-level sidebar link.
- [x] **Admin Sidebar (`OperatorLayout.tsx`):** Add **Notifications** (`/app/notifications`) as a top-level sidebar link.
- [x] **Partner Top Nav (`PartnerLayout.tsx`):** Add **Sub-publishers** (`/partner/sub-publishers`) to `PARTNER_NAV` (visible when `user.role === 'publisher'`).
- [x] **Partner Top Nav (`PartnerLayout.tsx`):** Add **Profile / Postback** link (`/partner/profile`).

### 2. Dashboard (`apps/web/src/pages/OverviewPage.tsx`)
- [x] Add **Latest clicks** and **Latest conversions** preview link (`Latest clicks & conv →`) + `All →` links on Offers/Publishers.
- [x] Add inline `Name or ID…` search on the **Top Offers** and **Top Publishers** cards.

### 3. Offer Create / Edit UI (`apps/web/src/pages/OfferFormPage.tsx` & `OffersPage.tsx`)
- [x] **Devices (`devices[]`):** Add toggle buttons/checkboxes for `Desktop (pc)`, `Android`, `iOS`, `Tablet`.
- [x] **Schedule Days (`days[]`):** Add `Mon`–`Sun` toggle buttons + quick presets (`Every day`, `Weekdays`, `Weekends`).
- [x] **Timezone (`timezone`):** Add timezone dropdown (`Intl.supportedValuesOf('timeZone')`).
- [x] **Expiry (`expiresAt`):** Add Date/Time picker + `Never expires` toggle.
- [x] **Click Rules (4 switches):**
  - [x] `Proxy check` (`filters.proxyCheck`)
  - [x] `HTTPS` (`filters.httpsOnly`)
  - [x] `Allow Snapchat browser` (`filters.allowSnapchatBrowser`)
  - [x] `Unique clicks` (`filters.uniqueClick`)
- [x] **Landing Pages:** Clear `Desktop`, `Android`, `iOS`, `Tablet` URL fields.
- [x] **PKR Input (Major Units):** Replace `Revenue (minor units)` / `Payout (minor units)` with normal PKR inputs and convert on submit.
- [x] **Offers Table (`OffersPage.tsx`):** Add `Expires` and `Timezone` columns.

### 4. Clicks & Conversions (`ClicksLogPage.tsx` & `ConversionReviewPage.tsx`)
- [x] **Add Missing Filter Dropdowns to `ClicksLogPage.tsx` & `ConversionReviewPage.tsx`:**
  - [x] `Offer` dropdown
  - [x] `Publisher` dropdown
  - [x] `Network` dropdown
  - [x] `Country` dropdown (Clicks)
  - [x] `Device` (`pc`, `android`, `ios`, `tablet`) dropdown (Clicks)
- [x] **Export CSV:** Add `Export CSV` button on Clicks Log & Conversion Review.
- [x] **Visitor / Device / User-Agent Column:** Shown in Clicks Log drawer & table.

### 5. Reports Breakdown (`ReportsPage.tsx`)
- [x] **Approved vs Unchecked (Pending) Columns:** Add `Approved`, `Unchecked` (pending), `Total Conv.`, and `Share %` columns in `ReportsPage.tsx` (and backend `/reports/run` query).
- [x] **Quick Report Presets / Tabs:** 1-click switching for `Networks Report`, `Offers Report`, `Publishers Report`, `Daily Margin`.

### 6. Publishers & Sub-Publishers (`PublishersPage.tsx` & `PartnerSubPublishersPage.tsx`)
- [x] **Admin Create/Edit Publisher (`PublishersPage.tsx`):**
  - [x] Optional **Set Password** field on create (in addition to invite email).
  - [x] Inline **Active / Pause** toggle in table rows + `Activity` tab.
- [x] **Publisher → Sub-Publishers (`PartnerSubPublishersPage.tsx`):**
  - [x] Add **Password** option when creating a sub-publisher.
  - [x] Add **`Log in as`** button so a publisher can impersonate their own sub-publisher.
  - [x] Add **Active / Pause** toggle button for each sub-publisher.
  - [x] Show sub-publisher `ID` / `display_code` and `Added` date.

### 7. Partner Portal Parity (`/partner/*`)
- [x] **Partner Clicks & Conversions View:** Allow publishers to filter their own Clicks & Conversions by `Offer`, `Country`, `Device`, `Status` + `Export CSV` in `PartnerReportsPage.tsx`.
- [x] **Partner Reports (`PartnerReportsPage.tsx`):** Add `Approved`, `Unchecked`, `Total`, `Share %` columns.
- [x] **Partner Profile Page (`/partner/profile`):** Dedicated profile page (`PartnerProfilePage.tsx`) for `Name`, `Email`, `Postback URL`, and `Password` change.

### 8. Live Business Data Migration (`scripts/import-afflooper.ts`) — *Deferred per user request*
- [ ] Create `scripts/import-afflooper.ts` with `--dry-run` and `--apply` flags reading `docs/afflooper_business_data.json` (skipped for now per user instruction).
