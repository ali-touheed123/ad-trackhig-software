import { EmptyState } from '../components/ui';

export function PortalPlaceholder({ title, phase }: { title: string; phase: string }) {
  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">{title}</h1>
        <p className="font-body text-body-sm text-surface-variant mt-1">
          Shell route ready — full module implementation arrives in {phase}.
        </p>
      </div>
      <EmptyState
        icon="construction"
        tone="primary"
        title={title}
        description={`This workspace view is wired to the ${phase} roadmap.`}
      />
    </div>
  );
}
