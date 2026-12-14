import { Outlet } from 'react-router-dom';

export function PublicLayout() {
  return (
    <div className="min-h-screen bg-background text-on-background">
      <Outlet />
    </div>
  );
}
