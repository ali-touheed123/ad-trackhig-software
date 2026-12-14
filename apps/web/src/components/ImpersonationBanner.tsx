import { useNavigate } from 'react-router-dom';
import { useAuth } from '../stores/useAuth';
import { Button } from './ui';

export function ImpersonationBanner() {
  const { impersonatedBy, user, exitImpersonation } = useAuth();
  const navigate = useNavigate();

  if (!impersonatedBy) return null;

  return (
    <div className="bg-amber-container text-amber-on-container border-b border-outline-variant px-gutter-xl py-1.5 flex items-center justify-between gap-gutter-md">
      <span className="font-label text-label-sm">
        Viewing workspace as <strong>{user?.email}</strong> ({user?.role}) — impersonated by{' '}
        <span className="font-mono">{impersonatedBy}</span>
      </span>
      <Button
        size="sm"
        variant="secondary"
        onClick={async () => {
          await exitImpersonation();
          navigate('/login');
        }}
      >
        Exit
      </Button>
    </div>
  );
}
