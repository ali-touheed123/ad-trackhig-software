# Brand Analytics — REST API Reference (`/api/v1`)

> Updated as endpoints are implemented. All `/api/v1` endpoints require authenticated session or Bearer API key unless marked `public`. `/api/v1/internal/worker-tick` requires `CRON_SECRET` or `INTERNAL_API_SECRET` in production (`503` if unconfigured, `401` if invalid).

| Method | Path | Role(s) | Request | Response |
|---|---|---|---|---|
| GET | `/healthz` | public | — | `{ ok, service, timestamp }` |
| POST | `/api/v1/auth/login` | public | `{ email, password }` | `{ accessToken, refreshToken, expiresAt, sessionId, mfaRequired, user }` |
| POST | `/api/v1/auth/2fa/verify` | auth (aal1 allowed) | `{ code, factorId? }` | `{ accessToken, refreshToken?, aal: 'aal2' }` |
| POST | `/api/v1/auth/logout` | auth (aal1 allowed) | — | `{ ok: true }` |
| POST | `/api/v1/auth/forgot` | public | `{ email }` | `{ ok: true }` |
| POST | `/api/v1/auth/accept-invite` | public | `{ token, password }` | `{ ok: true }` |
| GET | `/api/v1/auth/me` | auth (aal1 allowed) | — | `{ user, account, aal, mfaRequired, sessionId, impersonatedBy }` |
| GET | `/api/v1/auth/sessions` | auth | — | `{ data: Session[] }` |
| DELETE | `/api/v1/auth/sessions/:id` | auth | — | `{ ok: true }` |
| DELETE | `/api/v1/auth/sessions` | auth | — | `{ ok: true }` |
| POST | `/api/v1/auth/password` | auth | `{ currentPassword, newPassword }` | `{ ok: true }` |
| POST | `/api/v1/auth/2fa/enable` | auth (aal1 allowed) | `{}` or `{ factorId, code }` | `{ factorId, qrCode, secret, uri }` or `{ ok, backupCodes, accessToken }` |
| POST | `/api/v1/auth/2fa/disable` | auth | — | `{ ok: true }` |
| POST | `/api/v1/public/applications` | public | `{ name, company, email, website?, trafficSources[], estimatedMonthlyClicks, accountCode?, website_hp? }` | `{ id?, applicationCode, status: 'pending' }` |
| GET | `/api/v1/publisher-applications` | owner, manager | `?page&pageSize&q&status` | `{ data, page, pageSize, total }` |
| POST | `/api/v1/publisher-applications/:id/approve` | owner, manager | — | `{ application, publisher }` |
| POST | `/api/v1/publisher-applications/:id/reject` | owner, manager | — | `{ application }` |
| GET | `/api/v1/postback-templates` | owner, manager | — | `{ data: PostbackTemplate[] }` |
| GET/POST | `/api/v1/networks` | owner, manager | `networkInputSchema` | `{ data, page, pageSize, total }` / `{ network }` |
| PATCH/DELETE | `/api/v1/networks/:id` | owner, manager | partial `networkInputSchema` | `{ network }` / `{ ok: true }` |
| GET | `/api/v1/networks/:id/postback-template` | owner, manager | — | `{ template }` |
| POST | `/api/v1/networks/:id/test-postback` | owner, manager | — | `{ ok, networkId, softwareType, sampleUrl, checkedAt }` |
| GET/POST | `/api/v1/domains` | owner, manager | `domainInputSchema` | `{ data, trackerIp, trackerCname, page, pageSize, total }` / `{ domain }` |
| POST | `/api/v1/domains/:id/check-dns` | owner, manager | — | `{ domain, dns: { aRecords, cnameRecords, verified, expectedIp } }` |
| PATCH/DELETE | `/api/v1/domains/:id` | owner, manager | `{ status?, sslStatus? }` | `{ domain }` / `{ ok: true }` |
| GET/POST | `/api/v1/offers` | owner, manager | `?tab&q&country&tag&from&to` / `offerInputSchema` | `{ data, tabCounts, visibleColumns, page, pageSize, total }` / `{ offer }` |
| PUT | `/api/v1/offers/preferences` | owner, manager | `{ columns: string[] }` | `{ ok: true, columns }` |
| GET/PATCH/DELETE | `/api/v1/offers/:id` | owner, manager | partial `offerInputSchema` | `{ offer, publisherIds }` / `{ offer }` / `{ ok: true }` |
| POST | `/api/v1/offers/:id/clone` | owner, manager | — | `{ offer }` |
| POST | `/api/v1/offers/:id/archive` | owner, manager | — | `{ offer }` |
| POST | `/api/v1/offers/bulk` | owner, manager | `{ ids[], action: 'enable'\|'pause'\|'archive'\|'delete' }` | `{ ok: true, affected }` |
| POST | `/api/v1/offers/import` | owner, manager | `{ csvText, dryRun? }` | `{ totalRows, validCount, errorCount, errors[], createdIds[] }` |
| GET | `/api/v1/offers/:id/links` | owner, manager | `?publisherId` | `{ trackingUrl, postbackUrl }` |
| POST | `/api/v1/offers/:id/test-click` | owner, manager | — | `{ offerId, referrer, destinations: { pc, android, ios, tablet } }` |
| GET | `/api/v1/publishers` | owner, manager | `?page&pageSize&q&status&type` | `{ data, tabCounts, page, pageSize, total }` |
| POST | `/api/v1/publishers` | owner, manager | `{ name, company, email, type, parentPublisherId?, defaultPostbackUrl?, offerIds?, assignAllActive? }` | `{ publisher }` |
| GET/PATCH/DELETE | `/api/v1/publishers/:id` | owner, manager | `{ status?, notes?, canAddSubPublishers? }` | `{ publisher, balanceMinor, stats7d, subPublishers, payoutRates, recentConversions }` |
| PUT | `/api/v1/publishers/:id/payout-rates` | owner, manager | `{ rates: [{ offerId, payoutOverrideMinor }] }` | `{ ok: true }` |
| POST | `/api/v1/publishers/:id/login-as` | owner, manager | — | `{ accessToken, user, impersonatedBy }` |
| GET | `/go-go` (Tracker) | public (no auth) | `?o&p&sp&sub1..sub5` | `302` redirect or referrer bounce HTML |
| GET/POST | `/postback` (Tracker) | public (no auth) | `?c&payout&status&txn` | `{ ok, conversionId?, duplicate? }` |
| GET | `/healthz` (Tracker) | public | — | `{ ok, service, redisLatencyMs, streamLag, clickhouseInsertLagMs, version }` |
| GET | `/api/v1/clicks` | owner, manager, finance | `?pageSize&cursor&status&publisherId&offerId&country&device&fraudMin&fraudMax&clickId&ip&from&to` | `{ data, nextCursor, pageSize }` |
| GET | `/api/v1/clicks/stream` | owner, manager, finance | SSE (`live:{account_id}`) | `event: clicks` |
| GET | `/api/v1/traffic/publisher-activity` | owner, manager, finance | — | `{ data: PublisherActivity[] }` |
| GET | `/api/v1/conversions` | owner, manager, finance | `?page&pageSize&status&fraudBucket&publisherId&q` | `{ data, tabCounts, page, pageSize, total }` |
| GET | `/api/v1/conversions/:id/timeline` | owner, manager, finance | — | `{ conversion, click, ipMatch, deviceMatch }` |
| POST | `/api/v1/conversions/bulk` | owner, manager, finance | `{ ids[], action: 'approve'\|'reject'\|'reverse', reasonCode }` | `{ ok, updated, status }` |
| GET | `/api/v1/overview` | owner, manager, finance | `?from&to&tz&granularity` | `{ kpis, previousKpis, deltas, trend, topOffers, topPublishers, alerts }` |
| POST | `/api/v1/reports/run` | owner, manager, finance | `{ groupBy[], metrics[], filters, range, tz, compare, page, pageSize }` | `{ rows, totals, previousTotals?, deltas? }` |
| GET/POST | `/api/v1/reports/saved` | owner, manager, finance | `{ name, config }` | `{ data }` / `{ report }` |
| DELETE | `/api/v1/reports/saved/:id` | owner, manager, finance | — | `{ ok: true }` |
| POST | `/api/v1/reports/export` | owner, manager, finance | `{ format: 'csv'\|'xlsx'\|'pdf', ...reportParams }` | Binary stream (`csv`/`xlsx`/`pdf`) |
| POST | `/api/v1/reports/schedule` | owner, manager, finance | `{ name, config, schedule: { frequency, emails[], format } }` | `{ report }` |
| GET | `/api/v1/finance/summary` | owner, finance | — | `{ totalOwedMinor, paidThisMonthMinor, paidDeltaPct, receivedThisMonthMinor }` |
| GET | `/api/v1/finance/balances` | owner, finance | — | `{ data: PublisherBalance[] }` |
| GET/POST | `/api/v1/finance/payout-requests` | owner, finance | `/:id/approve` or `/:id/reject` | `{ data }` / `{ request }` |
| POST | `/api/v1/finance/payout-batches` | owner, finance | `{ publisherIds[], preview }` | `{ batch, items, csvContent }` |
| POST | `/api/v1/finance/adjustments` | owner, finance | `{ publisherId, amountMinor, reason }` | `{ entry }` |
| GET/POST | `/api/v1/finance/invoices` | owner, finance | `{ networkId?, period, amountMinor }` | `{ data }` / `{ invoice }` |
| POST | `/api/v1/finance/invoices/:id/mark-paid` | owner, finance | — | `{ invoice }` |
| GET | `/api/v1/finance/payments` | owner, finance | — | `{ data }` |
| POST | `/api/v1/finance/reconcile` | owner, finance | — | `{ checked, mismatches }` |
| GET | `/api/v1/partner/balance` | publisher | — | `{ availableMinor, pendingReviewMinor, totalPaidMinor, payoutMethod, history }` |
| PUT | `/api/v1/partner/payout-method` | publisher | `{ type, accountHolder, destination, routingOrSwift? }` | `{ ok, payoutMethod }` |
| POST | `/api/v1/partner/payout-requests` | publisher | `{ amountMinor? }` | `{ request }` |
| GET | `/api/v1/partner/home` | publisher, sub_publisher | `?days&tz` | `{ earnings, trend, recommendedOffers }` (stripped) |
| GET | `/api/v1/partner/offers` | publisher, sub_publisher | `?q&vertical&country&access` | `{ data, publisherPublicId }` (stripped) |
| POST | `/api/v1/partner/offers/:id/request-access` | publisher | — | `{ ok, status: 'requested' }` |
| GET | `/api/v1/partner/reports` | publisher, sub_publisher | `?from&to&tz&groupBy` | `{ rows, totals }` (stripped) |
| GET/POST | `/api/v1/partner/sub-publishers` | publisher | `{ name, email }` | `{ data }` / `{ subPublisher }` |
| GET/POST | `/api/v1/partner/notifications` | publisher, sub_publisher | `/:id/read` | `{ data, unreadCount }` / `{ ok: true }` |
| GET/POST | `/api/v1/offers/:id/requests` | owner, manager | `/:publisherId/:action` | `{ data }` / `{ ok, status }` |
| GET/POST | `/api/v1/notifications` | owner, manager | `{ heading, body, audience, channels[], scheduledAt? }` | `{ data }` / `{ notification }` |
| GET/POST | `/api/v1/automations` | owner, manager | `{ name, triggerType, actionType, requireConfirm }` | `{ data }` / `{ rule }` |
| PATCH/DELETE | `/api/v1/automations/:id` | owner, manager | `{ status?, requireConfirm? }` | `{ rule }` / `{ ok: true }` |
| GET | `/api/v1/automations/runs` | owner, manager | — | `{ data }` |
| POST | `/api/v1/automations/runs/:id/confirm` | owner, manager | — | `{ run }` |
| POST | `/api/v1/automations/runs/:id/dismiss` | owner, manager | — | `{ run }` |

## Phase 11 — Settings, Security, API Keys, Webhooks & Fraud Rules
| Method | Path | Role / Permission | Request | Response |
|---|---|---|---|---|
| GET | `/api/v1/settings/brand` | `settings:read` | — | `{ brand }` |
| PATCH | `/api/v1/settings/brand` | `settings:brand_write` | `{ brandName?, accentColor?, customLoginDomain? }` | `{ brand }` (contrast checked) |
| POST | `/api/v1/settings/brand/logo` | `settings:brand_write` | `{ filename, mimeType, dataBase64 }` | `{ logoUrl, width, height }` |
| GET | `/api/v1/settings/team` | `settings:read` | — | `{ data: Member[] }` |
| POST | `/api/v1/settings/team/invite` | `settings:team_write` | `{ name, email, role }` | `{ member }` |
| PATCH | `/api/v1/settings/team/:id` | `settings:team_write` | `{ role?, status?, name? }` | `{ member }` (blocks last owner removal) |
| DELETE | `/api/v1/settings/team/:id` | `settings:team_write` | — | `{ ok: true }` |
| GET | `/api/v1/settings/security` | `settings:read` | — | `{ security }` |
| PATCH | `/api/v1/settings/security` | `settings:security_write` | `{ twoFactorRequiredRoles?, loginAlertsEnabled?, sessionTimeoutMinutes? }` | `{ security }` |
| GET | `/api/v1/audit-log` | `settings:read` | `?actorId&entityType&action&from&to&page&limit` | `{ data, pagination }` |
| GET | `/api/v1/settings/referrer-exclusions` | `settings:read` | — | `{ data }` |
| POST | `/api/v1/settings/referrer-exclusions` | `offers:write` | `{ publisherId }` | `{ exclusion }` |
| DELETE | `/api/v1/settings/referrer-exclusions/:publisherId` | `offers:write` | — | `{ ok: true }` |
| GET | `/api/v1/settings/webhooks` | `settings:read` | — | `{ data }` |
| POST | `/api/v1/settings/webhooks` | `settings:security_write` | `{ name, url, events[] }` | `{ webhook }` (secret shown once; SSRF-checked) |
| PATCH | `/api/v1/settings/webhooks/:id` | `settings:security_write` | `{ name?, url?, events?, status? }` | `{ webhook }` |
| DELETE | `/api/v1/settings/webhooks/:id` | `settings:security_write` | — | `{ ok: true }` |
| GET | `/api/v1/settings/webhooks/:id/deliveries` | `settings:read` | — | `{ data }` |
| POST | `/api/v1/settings/webhooks/:id/test` | `settings:security_write` | — | `{ delivery }` (HMAC-SHA256 `X-Brand-Signature`) |
| POST | `/api/v1/settings/webhooks/:id/deliveries/:deliveryId/retry` | `settings:security_write` | — | `{ delivery }` |
| GET | `/api/v1/settings/api-keys` | `settings:read` | — | `{ data }` |
| POST | `/api/v1/settings/api-keys` | `settings:security_write` | `{ name, scopes[], rateLimitPerMin? }` | `{ apiKey, rawKey }` (shown once; Bearer SHA-256 auth) |
| DELETE | `/api/v1/settings/api-keys/:id` | `settings:security_write` | — | `{ ok: true, revokedAt }` |
| GET | `/api/v1/settings/ip-allowlist` | `settings:read` | — | `{ data, currentIp }` |
| POST | `/api/v1/settings/ip-allowlist` | `settings:security_write` | `{ cidr, label?, confirmLockout? }` | `{ entry }` (409 `LOCKOUT_RISK` if current IP excluded) |
| DELETE | `/api/v1/settings/ip-allowlist/:id` | `settings:security_write` | — | `{ ok: true }` |
| GET | `/api/v1/settings/preferences` | `settings:read` | — | `{ preferences }` |
| PATCH | `/api/v1/settings/preferences` | `settings:brand_write` | `{ defaultTimezone?, currency?, defaultLanguage? }` | `{ preferences }` (currency locked once ledger entries exist) |
| GET | `/api/v1/settings/fraud-rules` | `settings:read` | — | `{ rules, blocklist }` |
| PATCH | `/api/v1/settings/fraud-rules/:ruleType` | `offers:write` | `{ enabled?, weight?, action?, config? }` | `{ rule }` |
| POST | `/api/v1/settings/fraud-rules/blocklist` | `offers:write` | `{ ipOrCidr, reason? }` | `{ entry }` |
| DELETE | `/api/v1/settings/fraud-rules/blocklist/:id` | `offers:write` | — | `{ ok: true }` |

## Phase 12 — Platform Owner (`/platform/*`) & Operator Plan View
| Method | Path | Role / Permission | Request | Response |
|---|---|---|---|---|
| GET | `/api/v1/platform/operators` | `platform:manage` | `?status&planId&q` | `{ summary, data }` (computed MRR + ClickHouse/Redis monthly clicks) |
| POST | `/api/v1/platform/operators` | `platform:manage` | `{ name, ownerName, ownerEmail, planId, ... }` | `{ operator, owner }` |
| GET | `/api/v1/platform/operators/:id` | `platform:manage` | — | `{ operator, users, invoices, payments }` |
| PATCH | `/api/v1/platform/operators/:id` | `platform:manage` | `{ name?, brandName?, planId?, status? }` | `{ operator }` |
| POST | `/api/v1/platform/operators/:id/suspend` | `platform:manage` | `{ reason }` | `{ operator }` (blocks tracker & panel immediately) |
| POST | `/api/v1/platform/operators/:id/reactivate` | `platform:manage` | — | `{ operator }` |
| POST | `/api/v1/platform/operators/:id/login-as` | `platform:manage` | — | `{ accessToken, user, impersonatedBy }` (audited) |
| POST | `/api/v1/platform/operators/:id/payments` | `platform:manage` | `{ amountMinor, method, reference?, invoiceId? }` | `{ payment }` |
| GET | `/api/v1/platform/plans` | `platform:manage` | — | `{ data: Plan[] }` |
| POST | `/api/v1/platform/plans` | `platform:manage` | `{ name, priceMinor, monthlyClickQuota, domainLimit?, publisherLimit?, quotaBehavior }` | `{ plan }` |
| PATCH | `/api/v1/platform/plans/:id` | `platform:manage` | partial plan fields | `{ plan }` |
| GET | `/api/v1/platform/invoices` | `platform:manage` | `?status&q` | `{ data, settings }` |
| PATCH | `/api/v1/platform/settings` | `platform:manage` | `{ overdueGraceDays?, autoSuspendOverdue? }` | `{ settings }` |
| POST | `/api/v1/platform/invoices/generate` | `platform:manage` | — | `{ created, periodStart, periodEnd }` |
| POST | `/api/v1/platform/invoices/:id/remind` | `platform:manage` | — | `{ ok: true }` |
| POST | `/api/v1/platform/invoices/:id/mark-paid` | `platform:manage` | `{ method, reference }` | `{ invoice }` |
| GET | `/api/v1/platform/invoices/export` | `platform:manage` | — | `text/csv` |
| POST | `/api/v1/platform/invoices/auto-suspend-overdue` | `platform:manage` | `{ confirm: true }` | `{ suspendedCount }` |
| GET | `/api/v1/settings/plan` | `settings:read` | — | `{ plan, invoices }` |

## Phase 13 — Observability
| Method | Path | Role / Permission | Request | Response |
|---|---|---|---|---|
| GET | `/api/v1/admin/health` | `owner` | — | `{ ok, services, queues, lastAutomationRuns, timestamp }` |
