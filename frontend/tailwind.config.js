/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Golos Text', 'Segoe UI', 'sans-serif'],
        display: ['Manrope', 'Golos Text', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        surface: {
          page: 'rgb(var(--m3-page) / <alpha-value>)',
          lowest: 'rgb(var(--m3-lowest) / <alpha-value>)',
          low: 'rgb(var(--m3-low) / <alpha-value>)',
          container: 'rgb(var(--m3-container) / <alpha-value>)',
          high: 'rgb(var(--m3-high) / <alpha-value>)',
          highest: 'rgb(var(--m3-highest) / <alpha-value>)',
          inverse: 'rgb(var(--m3-inverse) / <alpha-value>)',
        },
        ink: {
          primary: 'rgb(var(--m3-ink) / <alpha-value>)',
          secondary: 'rgb(var(--m3-ink-secondary) / <alpha-value>)',
          muted: 'rgb(var(--m3-ink-muted) / <alpha-value>)',
          inverse: 'rgb(var(--m3-ink-inverse) / <alpha-value>)',
        },
        brand: {
          DEFAULT: 'rgb(var(--m3-brand) / <alpha-value>)',
          hover: 'rgb(var(--m3-brand-hover) / <alpha-value>)',
          'on-brand': 'rgb(var(--m3-on-brand) / <alpha-value>)',
          container: 'rgb(var(--m3-brand-container) / <alpha-value>)',
          'on-container': 'rgb(var(--m3-on-brand-container) / <alpha-value>)',
        },
        outline: {
          DEFAULT: 'rgb(var(--m3-outline) / <alpha-value>)',
          variant: 'rgb(var(--m3-outline-variant) / <alpha-value>)',
        },
      },
      borderRadius: {
        bento: '1.5rem',
        hero: '1.75rem',
      },
      boxShadow: {
        pill: '0 8px 24px rgb(11 14 20 / 0.08)',
        bento: '0 10px 30px rgb(11 14 20 / 0.05)',
        float: '0 20px 50px rgb(11 14 20 / 0.14)',
      },
    },
  },
  plugins: [],
};
