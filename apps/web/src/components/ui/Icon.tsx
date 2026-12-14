/**
 * Props:
 * | Prop      | Type   | Default | Description                    |
 * |-----------|--------|---------|--------------------------------|
 * | name      | string | -       | Material Symbols icon name     |
 * | className | string | ''      | Additional CSS classes         |
 */
import { cn } from '../../lib/cn';

export interface IconProps {
  name: string;
  className?: string;
}

export function Icon({ name, className }: IconProps) {
  return (
    <span className={cn('material-symbols-outlined shrink-0', className)} aria-hidden="true">
      {name}
    </span>
  );
}
