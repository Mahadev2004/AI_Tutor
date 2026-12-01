const color = (name) => `rgb(var(--${name}) / <alpha-value>)`
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: Object.fromEntries(['paper', 'paper-2', 'ink', 'ink-2', 'ink-muted', 'line', 'line-2', 'indigo', 'indigo-ink', 'indigo-tint', 'rose', 'rose-ink', 'clymber-600'].map(name => [name, color(name)])),
    },
  },
  plugins: [],
}
