import { useState } from 'react';
import { Icon } from '../components/ui';
import { ApiKeysTab } from '../features/settings/ApiKeysTab';
import { BrandTab } from '../features/settings/BrandTab';
import { IpAllowlistTab, LanguageTimezoneTab } from '../features/settings/IpAllowlistAndPrefsTab';
import { PlanBillingTab } from '../features/settings/PlanBillingTab';
import { FraudRulesTab, ReferrerRulesTab } from '../features/settings/ReferrerAndFraudTab';
import { SecurityAuditTab } from '../features/settings/SecurityAuditTab';
import { TeamTab } from '../features/settings/TeamTab';
import { WebhooksTab } from '../features/settings/WebhooksTab';
import { cn } from '../lib/cn';

type SettingsSection =
  | 'brand'
  | 'team'
  | 'security'
  | 'referrer'
  | 'webhooks'
  | 'api-keys'
  | 'ip-allowlist'
  | 'language'
  | 'fraud'
  | 'plan';

const SECTIONS: { id: SettingsSection; label: string; icon: string }[] = [
  { id: 'brand', label: 'Brand', icon: 'palette' },
  { id: 'team', label: 'Account and team', icon: 'group' },
  { id: 'security', label: 'Security & audit log', icon: 'shield' },
  { id: 'referrer', label: 'Referrer rules', icon: 'swap_calls' },
  { id: 'webhooks', label: 'Webhooks', icon: 'webhook' },
  { id: 'api-keys', label: 'API keys', icon: 'key' },
  { id: 'ip-allowlist', label: 'IP allowlist', icon: 'lan' },
  { id: 'language', label: 'Language & timezone', icon: 'language' },
  { id: 'fraud', label: 'Fraud rules', icon: 'gpp_maybe' },
  { id: 'plan', label: 'Plan & billing', icon: 'workspace_premium' },
];

export function SettingsPage() {
  const [active, setActive] = useState<SettingsSection>('brand');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">
          Settings
        </h1>
        <p className="text-body-sm text-surface-variant">
          Workspace branding, team access, security controls, webhooks, and developer credentials.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">
        <nav
          aria-label="Settings sections"
          className="rounded-md border border-outline-variant bg-surface p-2 space-y-1"
        >
          {SECTIONS.map((s) => {
            const isActive = active === s.id;
            return (
              <button
                key={s.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActive(s.id)}
                className={cn(
                  'w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-label-md text-start transition-colors',
                  isActive
                    ? 'bg-primary-container text-primary-on-container'
                    : 'text-surface-variant hover:bg-surface-container',
                )}
              >
                <Icon name={s.icon} className="text-[18px] shrink-0" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </nav>

        <div>
          {active === 'brand' && <BrandTab />}
          {active === 'team' && <TeamTab />}
          {active === 'security' && <SecurityAuditTab />}
          {active === 'referrer' && <ReferrerRulesTab />}
          {active === 'webhooks' && <WebhooksTab />}
          {active === 'api-keys' && <ApiKeysTab />}
          {active === 'ip-allowlist' && <IpAllowlistTab />}
          {active === 'language' && <LanguageTimezoneTab />}
          {active === 'fraud' && <FraudRulesTab />}
          {active === 'plan' && <PlanBillingTab />}
        </div>
      </div>
    </div>
  );
}
