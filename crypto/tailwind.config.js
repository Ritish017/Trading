/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'bg-void': '#0f1015',
        'bg-card': '#14151b',
        'bg-surface': '#1c1e27',
        'border-card': '#343540',
        'border-subtle': '#292a34',
        'accent-amber': '#f59e0b',
        'accent-amber-glow': 'rgba(245, 158, 11, 0.15)',
        'accent-cyan': '#fbbf24',
        'accent-cyan-glow': 'rgba(251, 191, 36, 0.15)',
        'bull-green': '#10b981',
        'bull-green-glow': 'rgba(16, 185, 129, 0.15)',
        'bear-red': '#ef4444',
        'bear-red-glow': 'rgba(239, 68, 68, 0.15)',
        'text-primary': '#f8fafc',
        'text-secondary': '#a8a8b3',
        'text-muted': '#64748b',
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'Fira Code', 'Roboto Mono', 'ui-monospace', 'monospace'],
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      animation: {
        'ticker': 'ticker-slide 35s linear infinite',
        'pulse-subtle': 'pulse-subtle 3s ease-in-out infinite',
      },
      keyframes: {
        'ticker-slide': {
          '0%': { transform: 'translateX(0%)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        'pulse-subtle': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.4' },
        },
      },
    },
  },
  plugins: [],
};
