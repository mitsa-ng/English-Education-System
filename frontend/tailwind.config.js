// 色票是 CSS 變數，Tailwind 無法自己加透明度：border-xxx/60 不會產生樣式，會退回淺灰預設色（深色模式看起來是白框）。
// 只套用在框線與外框；背景與文字若一起生效，既有畫面的對比會改變。
const withOpacity = (color) =>
  typeof color === 'string'
    ? color.startsWith('var(')
      ? ({ opacityValue }) =>
          opacityValue === undefined
            ? color
            : `color-mix(in srgb, ${color} calc(${opacityValue} * 100%), transparent)`
      : color
    : Object.fromEntries(Object.entries(color).map(([name, value]) => [name, withOpacity(value)]));

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      borderColor: ({ theme }) => ({
        ...withOpacity(theme('colors')),
        DEFAULT: 'var(--md-sys-color-outline-variant)',
      }),
      ringColor: ({ theme }) => withOpacity(theme('colors')),
      colors: {
        // Material 3 Expressive (M3E) Semantic Color Roles
        primary: {
          DEFAULT: 'var(--md-sys-color-primary)',
          container: 'var(--md-sys-color-primary-container)',
        },
        'on-primary': {
          DEFAULT: 'var(--md-sys-color-on-primary)',
          container: 'var(--md-sys-color-on-primary-container)',
        },
        secondary: {
          DEFAULT: 'var(--md-sys-color-secondary)',
          container: 'var(--md-sys-color-secondary-container)',
        },
        'on-secondary': {
          DEFAULT: 'var(--md-sys-color-on-secondary)',
          container: 'var(--md-sys-color-on-secondary-container)',
        },
        tertiary: {
          DEFAULT: 'var(--md-sys-color-tertiary)',
          container: 'var(--md-sys-color-tertiary-container)',
        },
        'on-tertiary': {
          container: 'var(--md-sys-color-on-tertiary-container)',
        },
        surface: {
          DEFAULT: 'var(--md-sys-color-surface)',
          'container-low': 'var(--md-sys-color-surface-container-low)',
          container: 'var(--md-sys-color-surface-container)',
          'container-high': 'var(--md-sys-color-surface-container-high)',
          'container-highest': 'var(--md-sys-color-surface-container-highest)',
        },
        'on-surface': {
          DEFAULT: 'var(--md-sys-color-on-surface)',
          variant: 'var(--md-sys-color-on-surface-variant)',
        },
        outline: {
          DEFAULT: 'var(--md-sys-color-outline)',
          variant: 'var(--md-sys-color-outline-variant)',
        },
        error: {
          DEFAULT: 'var(--md-sys-color-error)',
          container: 'var(--md-sys-color-error-container)',
        },
        'on-error': {
          DEFAULT: 'var(--md-sys-color-on-error)',
          container: 'var(--md-sys-color-on-error-container)',
        },
        success: {
          DEFAULT: 'var(--md-sys-color-success)',
          container: 'var(--md-sys-color-success-container)',
        },
        'on-success': {
          container: 'var(--md-sys-color-on-success-container)',
        },
        warning: {
          DEFAULT: 'var(--md-sys-color-warning)',
          container: 'var(--md-sys-color-warning-container)',
        },
        'on-warning': {
          container: 'var(--md-sys-color-on-warning-container)',
        },
        // Legacy brand scale aligned to M3E Purple Seed (#6750A4)
        brand: {
          50: '#FEF7FF',
          100: '#F3EDF7',
          200: '#EADDFF',
          300: '#D2BCFC',
          400: '#A98CE8',
          500: '#7F67BE',
          600: '#6750A4',
          700: '#4F378B',
          800: '#381E72',
          900: '#21005D',
          950: '#141317',
        },
      },
      fontFamily: {
        sans: [
          'Roboto',
          '"Noto Sans TC"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          '"Cascadia Code"',
          '"SF Mono"',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      borderRadius: {
        'm3-sm': '8px',
        'm3-md': '16px',
        'm3-lg': '20px',
        'm3-xl': '24px',
        'm3-2xl': '28px',
      },
      minHeight: {
        touch: '44px',
      },
      minWidth: {
        touch: '44px',
      },
    },
  },
  plugins: [],
};
