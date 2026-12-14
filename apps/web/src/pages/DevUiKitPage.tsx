import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useDirection } from '../stores/useDirection';
import { useRange } from '../stores/useRange';
import { useTheme } from '../stores/useTheme';
import {
  Badge,
  BarChartCard,
  Button,
  Card,
  CommandPalette,
  ConfirmDialog,
  CopyField,
  DataTable,
  DateRangePicker,
  Drawer,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  KpiSkeleton,
  LineChartCard,
  Modal,
  MultiSelect,
  SearchInput,
  StatusPill,
  TableSkeleton,
  Tabs,
  useToast,
  type SelectOption,
} from '../components/ui';

interface SampleRow {
  id: string;
  label: string;
  status: 'active' | 'paused' | 'pending';
  metricA: number;
  metricB: string;
}

const SAMPLE_ROWS: SampleRow[] = [
  { id: 'ROW-01', label: 'Component row A', status: 'active', metricA: 1200, metricB: '$0.00' },
  { id: 'ROW-02', label: 'Component row B', status: 'pending', metricA: 480, metricB: '$0.00' },
  { id: 'ROW-03', label: 'Component row C', status: 'paused', metricA: 0, metricB: '$0.00' },
];

const SAMPLE_SERIES = [
  { bucket: 'D1', current: 12, previous: 9 },
  { bucket: 'D2', current: 18, previous: 14 },
  { bucket: 'D3', current: 15, previous: 16 },
  { bucket: 'D4', current: 24, previous: 17 },
  { bucket: 'D5', current: 29, previous: 20 },
];

const COLUMNS: ColumnDef<SampleRow>[] = [
  { accessorKey: 'id', header: 'ID' },
  { accessorKey: 'label', header: 'Label' },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => <StatusPill status={row.original.status} />,
  },
  {
    accessorKey: 'metricA',
    header: 'Count',
    meta: { align: 'end' },
  },
  {
    accessorKey: 'metricB',
    header: 'Amount',
    meta: { align: 'end' },
  },
];

const ASYNC_OPTIONS: SelectOption[] = [
  { id: 'opt_1', label: 'Option Alpha', meta: 'ID-01' },
  { id: 'opt_2', label: 'Option Beta', meta: 'ID-02' },
  { id: 'opt_3', label: 'Option Gamma', meta: 'ID-03' },
];

export function DevUiKitPage() {
  const { theme, toggleTheme } = useTheme();
  const { dir, toggleDirection } = useDirection();
  const range = useRange();
  const { showToast } = useToast();

  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [multi, setMulti] = useState<string[]>(['opt_1']);
  const [page, setPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-on-background">
      <header className="sticky top-0 z-20 h-14 bg-surface border-b border-outline-variant px-gutter-2xl flex items-center justify-between gap-gutter-lg">
        <div className="flex items-center gap-gutter-md">
          <div className="w-7 h-7 rounded-md bg-primary text-primary-foreground flex items-center justify-center">
            <Icon name="analytics" className="text-headline-md" />
          </div>
          <span className="font-headline text-headline-sm text-surface-on-surface">Brand</span>
          <Badge tone="primary">UI Kit</Badge>
          <span className="text-outline-variant">/</span>
          <Link to="/login" className="font-label text-label-sm text-primary hover:underline">
            Back to /login
          </Link>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setCmdOpen(true)}
            leftIcon={<Icon name="search" className="text-headline-sm" />}
          >
            Quick jump (Ctrl K)
          </Button>
          <Button size="sm" variant="secondary" onClick={toggleDirection}>
            <span className="font-mono text-mono-xs uppercase">{dir}</span>
          </Button>
          <Button
            variant="icon"
            onClick={toggleTheme}
            aria-label="Toggle dark mode"
            leftIcon={
              <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-headline-md" />
            }
          />
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-gutter-2xl flex flex-col gap-section">
        {/* Buttons, Badges, StatusPills */}
        <Card title="Buttons, Badges & Status Pills">
          <div className="flex flex-wrap items-center gap-gutter-md">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="primary" leftIcon={<Icon name="add" className="text-headline-sm" />}>
              With icon
            </Button>
            <Button
              variant="icon"
              aria-label="Settings"
              leftIcon={<Icon name="settings" className="text-headline-md" />}
            />
            <Badge tone="neutral">Neutral</Badge>
            <Badge tone="primary">Primary</Badge>
            <Badge tone="violet">Violet</Badge>
            <Badge tone="teal">Teal</Badge>
            <Badge tone="amber">Amber</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm mt-gutter-lg">
            <StatusPill status="active" />
            <StatusPill status="paused" />
            <StatusPill status="pending" />
            <StatusPill status="error" />
            <StatusPill status="info" />
          </div>
        </Card>

        {/* KPI Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
          <KpiCard
            variant="hero"
            label="Hero Metric"
            value="--"
            comparison="vs previous period"
            delta="0.0%"
            icon="payments"
          />
          <KpiCard label="Metric Blue" value="--" accent="blue" icon="ads_click" delta="+0.0%" />
          <KpiCard label="Metric Teal" value="--" accent="teal" icon="check_circle" />
          <KpiCard
            label="Metric Amber"
            value="--"
            accent="amber"
            icon="warning"
            delta="-0.0%"
            deltaTone="negative"
          />
        </section>

        {/* Controls: Tabs, Search, MultiSelect, DateRangePicker, CopyField */}
        <Card title="Inputs, Pickers & CopyField">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
            <div className="flex flex-col gap-gutter-md">
              <Tabs
                value={tab}
                onChange={setTab}
                items={[
                  { id: 'all', label: 'All', count: 3 },
                  { id: 'active', label: 'Active', count: 1 },
                  { id: 'paused', label: 'Paused', count: 1 },
                ]}
              />
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search items…"
                shortcut="Ctrl K"
              />
              <MultiSelect
                label="Async MultiSelect"
                value={multi}
                onChange={setMulti}
                loadOptions={async (q) =>
                  ASYNC_OPTIONS.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()))
                }
              />
            </div>
            <div className="flex flex-col gap-gutter-md">
              <DateRangePicker
                from={range.from}
                to={range.to}
                tz={range.tz}
                preset={range.preset}
                onPreset={range.setPreset}
                onCustom={range.setCustomRange}
                onTimezone={range.setTimezone}
              />
              <CopyField
                label="Tracking URL Template"
                value="https://track.example.com/go-go?o={offer}&p={pub}"
              />
            </div>
          </div>
        </Card>

        {/* DataTable */}
        <DataTable
          data={SAMPLE_ROWS}
          columns={COLUMNS}
          page={page}
          pageSize={10}
          total={SAMPLE_ROWS.length}
          onPageChange={setPage}
          enableSelection
          totals={{ id: 'Totals', metricA: 1680, metricB: '$0.00' }}
          bulkActions={(rows, clear) => (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                showToast({
                  message: `Action triggered on ${rows.length} row(s)`,
                  tone: 'success',
                  onUndo: clear,
                });
              }}
            >
              Bulk action
            </Button>
          )}
        />

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-xl">
          <LineChartCard
            title="Trend (Line)"
            subtitle="Primary hue + comparison grey"
            data={SAMPLE_SERIES}
            xKey="bucket"
            yKey="current"
            prevKey="previous"
          />
          <BarChartCard
            title="Volume (Bar)"
            subtitle="Primary hue + comparison grey"
            data={SAMPLE_SERIES}
            xKey="bucket"
            yKey="current"
            prevKey="previous"
          />
        </div>

        {/* Empty, Error, Skeletons */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-xl">
          <EmptyState
            icon="local_offer"
            tone="primary"
            title="Empty state"
            description="State what is missing and offer one clear next action."
            action={
              <Button leftIcon={<Icon name="add" className="text-headline-sm" />}>Primary CTA</Button>
            }
          />
          <ErrorState
            title="Failed to load resource"
            description="Network or server error occurred while fetching data."
            onRetry={() => showToast({ message: 'Retried request', tone: 'info' })}
          />
        </div>

        <KpiSkeleton count={3} />
        <TableSkeleton rows={3} columns={5} />

        {/* Overlays */}
        <Card title="Overlays & Toasts">
          <div className="flex flex-wrap gap-gutter-sm">
            <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
              Open Drawer
            </Button>
            <Button variant="secondary" onClick={() => setModalOpen(true)}>
              Open Modal
            </Button>
            <Button variant="danger" onClick={() => setConfirmOpen(true)}>
              Open ConfirmDialog
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                showToast({
                  message: 'Saved changes',
                  tone: 'success',
                  onUndo: () => showToast({ message: 'Undone', tone: 'info' }),
                })
              }
            >
              Show Toast with Undo
            </Button>
          </div>
        </Card>
      </main>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Sample Drawer"
        subtitle="Slide-over panel"
        footer={
          <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
            Close
          </Button>
        }
      >
        <p className="font-body text-body-sm text-surface-variant">
          Drawer body content renders here.
        </p>
      </Drawer>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Sample Modal"
        footer={
          <Button variant="primary" onClick={() => setModalOpen(false)}>
            Done
          </Button>
        }
      >
        <p className="font-body text-body-sm text-surface-variant">Modal body content.</p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => showToast({ message: 'Confirmed action', tone: 'success' })}
        title="Confirm action"
        description="Are you sure you want to proceed?"
        tone="danger"
      />

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        items={[
          {
            id: 'login',
            label: 'Go to Login',
            group: 'Auth',
            icon: 'login',
            onSelect: () => {
              window.location.href = '/login';
            },
          },
        ]}
      />
    </div>
  );
}
