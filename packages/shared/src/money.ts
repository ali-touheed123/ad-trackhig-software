import { z } from 'zod';

export const CurrencyCodeSchema = z.string().length(3).toUpperCase();

export const MoneySchema = z.object({
  amountMinor: z.number().int(),
  currency: CurrencyCodeSchema.default('USD'),
});

export type Money = z.infer<typeof MoneySchema>;

const CURRENCY_DECIMALS: Record<string, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  PKR: 2,
  JPY: 0,
};

export function formatMoney(amountMinor: number, currency = 'USD', locale = 'en-US'): string {
  const decimals = CURRENCY_DECIMALS[currency] ?? 2;
  const divisor = 10 ** decimals;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amountMinor / divisor);
}
