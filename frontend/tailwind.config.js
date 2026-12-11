/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: '#102A43',
          900: '#0B1E30',
          800: '#102A43',
          700: '#1B3B5A',
          600: '#244B70',
        },
        brand: {
          blue: '#1769AA',
          cyan: '#16B8C4',
          teal: '#0D9488',
          green: '#16A36A',
          amber: '#E9A23B',
          danger: '#DC4545',
          bg: '#F4F7FB',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16, 42, 67, 0.05), 0 1px 3px rgba(16, 42, 67, 0.04)',
        elevated: '0 4px 12px rgba(16, 42, 67, 0.08)',
      },
    },
  },
  plugins: [],
};
