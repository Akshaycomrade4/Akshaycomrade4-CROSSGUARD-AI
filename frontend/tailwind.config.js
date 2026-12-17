/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#0B1220',
          900: '#111C2E',
          800: '#162338',
          700: '#1E2F4A',
          600: '#273D5E',
        },
        brand: {
          blue: '#3B82F6',
          cyan: '#22D3EE',
        },
        risk: {
          high: '#EF4444',
          medium: '#F59E0B',
          low: '#22C55E',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        panel: '0 10px 30px -12px rgba(2, 6, 23, 0.65)',
      },
    },
  },
  plugins: [],
};
