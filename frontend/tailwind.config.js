/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Golos Text', 'Segoe UI', 'sans-serif'],
        display: ['PT Serif', 'Georgia', 'serif'],
      },
      colors: {
        white: 'oklch(0.995 0.004 180)',
        black: 'oklch(0.255 0.035 215)',
        slate: {
          50: 'oklch(0.978 0.008 180)',
          100: 'oklch(0.945 0.012 185)',
          200: 'oklch(0.88 0.014 190)',
          300: 'oklch(0.77 0.018 195)',
          400: 'oklch(0.61 0.022 205)',
          500: 'oklch(0.53 0.025 215)',
          600: 'oklch(0.45 0.03 215)',
          700: 'oklch(0.39 0.035 215)',
          800: 'oklch(0.31 0.035 215)',
          900: 'oklch(0.255 0.035 215)',
        },
        blue: {
          50: 'oklch(0.95 0.025 240)',
          100: 'oklch(0.9 0.045 240)',
          200: 'oklch(0.81 0.07 240)',
          300: 'oklch(0.72 0.09 240)',
          500: 'oklch(0.52 0.12 245)',
          600: 'oklch(0.46 0.115 245)',
          700: 'oklch(0.39 0.105 245)',
          800: 'oklch(0.34 0.09 245)',
        },
        indigo: {
          50: 'oklch(0.95 0.022 250)',
          100: 'oklch(0.9 0.04 250)',
          200: 'oklch(0.82 0.06 250)',
          600: 'oklch(0.46 0.1 250)',
          700: 'oklch(0.39 0.09 250)',
          800: 'oklch(0.34 0.08 250)',
        },
        emerald: {
          50: 'oklch(0.95 0.025 170)',
          100: 'oklch(0.9 0.045 170)',
          200: 'oklch(0.81 0.065 170)',
          300: 'oklch(0.72 0.08 170)',
          500: 'oklch(0.54 0.11 166)',
          600: 'oklch(0.47 0.1 166)',
          700: 'oklch(0.4 0.085 166)',
          800: 'oklch(0.34 0.075 166)',
        },
      },
      borderRadius: {
        xl: '0.65rem',
        '2xl': '0.9rem',
        '3xl': '1.2rem',
      },
      boxShadow: {
        sm: '0 1px 2px oklch(0.255 0.035 215 / 0.05)',
        md: '0 8px 24px oklch(0.255 0.035 215 / 0.08)',
        lg: '0 16px 40px oklch(0.255 0.035 215 / 0.1)',
        xl: '0 20px 50px oklch(0.255 0.035 215 / 0.12)',
        '2xl': '0 24px 70px oklch(0.255 0.035 215 / 0.16)',
      },
    },
  },
  plugins: [],
};
