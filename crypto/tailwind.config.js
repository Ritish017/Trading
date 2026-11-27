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
        'bg-void': '#090d16',
        'bg-card': '#0f172a',
        'bg-surface': '#131d31',
        'border-card': '#1e293b',
        'border-subtle': '#162032',
        'accent-amber': '#f59e0b',
        'accent-amber-glow': 'rgba(245, 158, 11, 0.15)',
        'accent-cyan': '#06b6d4',
        'accent-cyan-glow': 'rgba(6, 182, 212, 0.15)',
        'bull-green': '#10b981',
        'bull-green-glow': 'rgba(16, 185, 129, 0.15)',
        'bear-red': '#ef4444',
        'bear-red-glow': 'rgba(239, 68, 68, 0.15)',
        'text-primary': '#f8fafc',
        'text-secondary': '#94a3b8',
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
