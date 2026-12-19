/** @type {import('tailwindcss').Config} */
export default {
  content: ['./client/index.html', './client/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#FAF9F7',
        surface: '#FFFFFF',
        subtle: '#F4F2EE',
        line: '#E8E5DF',
        'line-strong': '#D8D4CC',
        ink: '#1B1A18',
        'ink-soft': '#52504B',
        muted: '#8A8780',
        accent: {
          DEFAULT: '#2A6B60',
          hover: '#22574E',
          soft: '#EAF1EF',
          ring: '#C7DEDA'
        },
        danger: {
          DEFAULT: '#B4442E',
          soft: '#FBEDEA'
        }
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif'
        ]
      },
      boxShadow: {
        hairline: '0 1px 2px rgba(27, 26, 24, 0.04)',
        card: '0 1px 2px rgba(27, 26, 24, 0.04), 0 8px 24px -16px rgba(27, 26, 24, 0.14)',
        lifted: '0 2px 4px rgba(27, 26, 24, 0.05), 0 18px 40px -20px rgba(27, 26, 24, 0.25)',
        focus: '0 0 0 3px rgba(42, 107, 96, 0.16)'
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' }
        },
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(6px)' },
          to: { opacity: '1', transform: 'translateY(0)' }
        },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.97)' },
          to: { opacity: '1', transform: 'scale(1)' }
        },
        'slide-in-right': {
          from: { opacity: '0', transform: 'translateX(16px)' },
          to: { opacity: '1', transform: 'translateX(0)' }
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' }
        }
      },
      animation: {
        'fade-in': 'fade-in 200ms ease-out both',
        'fade-up': 'fade-up 260ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'scale-in': 'scale-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'slide-in-right': 'slide-in-right 220ms cubic-bezier(0.22, 1, 0.36, 1) both'
      }
    }
  },
  plugins: []
};
