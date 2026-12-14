/**
 * Props:
 * | Component    | Prop     | Type                       | Default | Description                  |
 * |--------------|----------|----------------------------|---------|------------------------------|
 * | LineChartCard| title    | string                     | -       | Chart card title             |
 * | LineChartCard| data     | Record<string, unknown>[]  | -       | Series data points           |
 * | LineChartCard| xKey     | string                     | -       | X-axis field                 |
 * | LineChartCard| yKey     | string                     | -       | Primary series field         |
 * | LineChartCard| prevKey  | string                     | -       | Optional grey comparison key |
 * | BarChartCard | ...      | same                       | -       | Single-hue + grey bar chart  |
 */
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from './Card';

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  data: Array<Record<string, unknown>>;
  xKey: string;
  yKey: string;
  prevKey?: string;
  height?: number;
  className?: string;
}

export function LineChartCard({
  title,
  subtitle,
  data,
  xKey,
  yKey,
  prevKey,
  height = 240,
  className,
}: ChartCardProps) {
  return (
    <Card title={title} subtitle={subtitle} className={className}>
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-outline-variant)" />
            <XAxis
              dataKey={xKey}
              tick={{ fill: 'var(--color-on-surface-variant)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: 'var(--color-on-surface-variant)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-on-surface)',
                borderColor: 'var(--color-outline-variant)',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
            {prevKey && (
              <Line
                type="monotone"
                dataKey={prevKey}
                stroke="var(--color-outline)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
              />
            )}
            <Line
              type="monotone"
              dataKey={yKey}
              stroke="var(--color-primary)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export function BarChartCard({
  title,
  subtitle,
  data,
  xKey,
  yKey,
  prevKey,
  height = 240,
  className,
}: ChartCardProps) {
  return (
    <Card title={title} subtitle={subtitle} className={className}>
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-outline-variant)" />
            <XAxis
              dataKey={xKey}
              tick={{ fill: 'var(--color-on-surface-variant)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: 'var(--color-on-surface-variant)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-on-surface)',
                borderColor: 'var(--color-outline-variant)',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
            {prevKey && (
              <Bar dataKey={prevKey} fill="var(--color-surface-container-high)" radius={[4, 4, 0, 0]} />
            )}
            <Bar dataKey={yKey} fill="var(--color-primary)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
