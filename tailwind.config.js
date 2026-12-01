/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Oswald"', '"Inter"', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        ink: {
          50: '#f7f6f3',
          100: '#edebe5',
          200: '#d9d5ca',
          300: '#b8b3a4',
          400: '#8f8977',
          500: '#6e6858',
          600: '#55503f',
          700: '#403c2f',
          800: '#2a271e',
          900: '#1a1812',
          950: '#0b0a07',
        },
        gold: {
          50: '#fbf9eb',
          100: '#f6f0cd',
          200: '#ecdf9b',
          300: '#e2c860',
          400: '#d9b53a',
          500: '#c9a227',
          600: '#ab7f1d',
          700: '#845e19',
          800: '#6c4b1d',
          900: '#5c3e1e',
          950: '#331f0c',
        },
        vermilion: {
          50: '#fdf3f0',
          100: '#fbe3dc',
          200: '#f6c4b6',
          300: '#ef9b83',
          400: '#e56b4c',
          500: '#d94a28',
          600: '#bc3618',
          700: '#9a2a14',
          800: '#7c2414',
          900: '#662115',
        },
      },
      boxShadow: {
        gold: '0 0 0 1px rgba(201,162,39,0.35), 0 20px 45px -25px rgba(201,162,39,0.45)',
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.45s ease-out both',
      },
    },
  },
  plugins: [],
};
