import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { Button, Card, useToast } from '../../components/ui';

interface BrandData {
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  customLoginDomain: string | null;
}

export function BrandTab() {
  const { showToast } = useToast();
  const [brand, setBrand] = useState<BrandData>({
    brandName: '',
    logoUrl: null,
    accentColor: '#4338CA',
    customLoginDomain: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ brand: BrandData }>('/settings/brand');
      setBrand(res.brand);
      if (res.brand.accentColor) {
        document.documentElement.style.setProperty('--color-primary', res.brand.accentColor);
      }
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to load brand settings',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ brand: BrandData }>('/settings/brand', {
        method: 'PATCH',
        body: JSON.stringify({
          brandName: brand.brandName,
          accentColor: brand.accentColor,
          customLoginDomain: brand.customLoginDomain?.trim() || null,
        }),
      });
      setBrand(res.brand);
      document.documentElement.style.setProperty('--color-primary', res.brand.accentColor);
      showToast({ message: 'Brand settings saved', tone: 'success' });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to save brand settings',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'image/png' && file.type !== 'image/svg+xml') {
      showToast({ message: 'Only PNG (>=128px) or SVG files are allowed', tone: 'error' });
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result ?? '');
        const res = await apiRequest<{ logoUrl: string }>('/settings/brand/logo', {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type,
            dataBase64: dataUrl,
          }),
        });
        setBrand((prev) => ({ ...prev, logoUrl: res.logoUrl }));
        showToast({ message: 'Brand logo uploaded', tone: 'success' });
      } catch (err) {
        showToast({
          message: err instanceof Error ? err.message : 'Logo upload failed',
          tone: 'error',
        });
      }
    };
    reader.readAsDataURL(file);
  };

  if (loading) {
    return (
      <Card>
        <div className="h-40 animate-pulse rounded bg-surface-container" />
      </Card>
    );
  }

  return (
    <Card>
      <div className="border-b border-outline-variant pb-4 mb-4">
        <h2 className="font-headline text-headline-md text-surface-on-surface">
          Brand
        </h2>
        <p className="text-body-sm text-surface-variant">
          Customize your workspace identity, accent colour, logo, and custom partner login domain.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className="block text-label-md mb-1" htmlFor="brand-name-input">
            Brand name
          </label>
          <input
            id="brand-name-input"
            type="text"
            required
            value={brand.brandName}
            onChange={(e) => setBrand({ ...brand, brandName: e.target.value })}
            className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
        </div>

        <div>
          <label className="block text-label-md mb-1">Logo (PNG ≥ 128×128px or SVG)</label>
          <div className="flex items-center gap-4">
            {brand.logoUrl ? (
              <img
                src={brand.logoUrl}
                alt="Brand logo"
                className="h-14 w-14 rounded-md border border-outline-variant object-contain bg-surface-low p-1"
              />
            ) : (
              <div className="h-14 w-14 rounded-md border border-dashed border-outline-variant flex items-center justify-center text-label-sm text-surface-variant">
                No logo
              </div>
            )}
            <input
              type="file"
              accept="image/png,image/svg+xml"
              onChange={handleLogoUpload}
              className="text-body-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-label-md mb-1" htmlFor="accent-color-input">
            Accent colour
          </label>
          <div className="flex items-center gap-3">
            <input
              id="accent-color-input"
              type="color"
              value={brand.accentColor}
              onChange={(e) => {
                const val = e.target.value;
                setBrand({ ...brand, accentColor: val });
                document.documentElement.style.setProperty('--color-primary', val);
              }}
              className="h-10 w-14 rounded border border-outline-variant cursor-pointer"
            />
            <input
              type="text"
              value={brand.accentColor}
              onChange={(e) => setBrand({ ...brand, accentColor: e.target.value })}
              className="w-32 rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 font-mono text-mono-sm"
            />
            <span className="text-body-sm text-surface-variant">
              Applied live (minimum 3.0:1 contrast against white)
            </span>
          </div>
        </div>

        <div>
          <label className="block text-label-md mb-1" htmlFor="login-domain-input">
            Custom login domain
          </label>
          <input
            id="login-domain-input"
            type="text"
            placeholder="partners.yourdomain.com"
            value={brand.customLoginDomain ?? ''}
            onChange={(e) => setBrand({ ...brand, customLoginDomain: e.target.value })}
            className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 font-mono text-mono-sm"
          />
          <p className="mt-1.5 text-body-sm text-surface-variant">
            DNS setup: Add a <span className="font-mono">CNAME</span> record pointing{' '}
            <span className="font-mono">{brand.customLoginDomain || 'partners.yourdomain.com'}</span>{' '}
            to <span className="font-mono">edge.brandanalytics.io</span>.
          </p>
        </div>

        <Button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save brand settings'}
        </Button>
      </form>
    </Card>
  );
}
