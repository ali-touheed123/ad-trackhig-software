import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: 'var(--color-primary)',
          foreground: 'var(--color-on-primary)',
          container: 'var(--color-primary-container)',
          'on-container': 'var(--color-on-primary-container)',
        },
        violet: {
          DEFAULT: 'var(--color-violet)',
          container: 'var(--color-violet-container)',
          'on-container': 'var(--color-on-violet-container)',
        },
        teal: {
          DEFAULT: 'var(--color-teal)',
          container: 'var(--color-teal-container)',
          'on-container': 'var(--color-on-teal-container)',
        },
        amber: {
          DEFAULT: 'var(--color-amber)',
          container: 'var(--color-amber-container)',
          'on-container': 'var(--color-on-amber-container)',
        },
        blue: {
          DEFAULT: 'var(--color-blue)',
          container: 'var(--color-blue-container)',
          'on-container': 'var(--color-on-blue-container)',
        },
        background: 'var(--color-background)',
        'on-background': 'var(--color-on-background)',
        surface: {
          DEFAULT: 'var(--color-surface)',
          'on-surface': 'var(--color-on-surface)',
          low: 'var(--color-surface-container-low)',
          container: 'var(--color-surface-container)',
          high: 'var(--color-surface-container-high)',
          variant: 'var(--color-on-surface-variant)',
        },
        outline: {
          DEFAULT: 'var(--color-outline)',
          variant: 'var(--color-outline-variant)',
        },
        status: {
          'active-bg': 'var(--color-status-active-bg)',
          'active-text': 'var(--color-status-active-text)',
          'paused-bg': 'var(--color-status-paused-bg)',
          'paused-text': 'var(--color-status-paused-text)',
          'pending-bg': 'var(--color-status-pending-bg)',
          'pending-text': 'var(--color-status-pending-text)',
          'error-bg': 'var(--color-status-error-bg)',
          'error-text': 'var(--color-status-error-text)',
          'info-bg': 'var(--color-status-info-bg)',
          'info-text': 'var(--color-status-info-text)',
        },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"Source Code Pro"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        sm: '4px',
        md: '6px',
        DEFAULT: '8px',
        lg: '12px',
        full: '9999px',
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '12px',
        'gutter-lg': '16px',
        'gutter-xl': '20px',
        'gutter-2xl': '24px',
        section: '32px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px rgba(15, 23, 42, 0.03)',
        popover: '0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 4px 10px -2px rgba(15, 23, 42, 0.06)',
      },
      transitionDuration: {
        state: '100ms',
        enter: '180ms',
        exit: '120ms',
      },
      transitionTimingFunction: {
        enter: 'cubic-bezier(0.2, 0, 0, 1)',
        exit: 'cubic-bezier(0.3, 0, 1, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
