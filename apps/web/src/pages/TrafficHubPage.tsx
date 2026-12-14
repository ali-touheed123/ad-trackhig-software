import { useState } from 'react';
import { Tabs } from '../components/ui';
import { ClicksLogPage } from './ClicksLogPage';
import { ConversionReviewPage } from './ConversionReviewPage';
import { DomainsPage } from './DomainsPage';

export function TrafficHubPage() {
  const [section, setSection] = useState<'clicks' | 'conversions' | 'domains'>('clicks');

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Traffic</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Live click stream, conversion review queue, and tracking domains.
          </p>
        </div>

        <Tabs
          value={section}
          onChange={(v) => setSection(v as 'clicks' | 'conversions' | 'domains')}
          items={[
            { id: 'clicks', label: 'Clicks Log' },
            { id: 'conversions', label: 'Conversion Review' },
            { id: 'domains', label: 'Domains' },
          ]}
        />
      </div>

      {section === 'clicks' && <ClicksLogPage />}
      {section === 'conversions' && <ConversionReviewPage />}
      {section === 'domains' && <DomainsPage />}
    </div>
  );
}
