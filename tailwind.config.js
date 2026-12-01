/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Cormorant Garamond"', 'serif'],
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
          950: '#0f0e0a',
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
        bamboo: {
          50: '#f2f7f2',
          100: '#e0ece0',
          200: '#c2d9c4',
          300: '#99bd9d',
          400: '#6f9d77',
          500: '#4f805a',
          600: '#3b6748',
          700: '#30523b',
          800: '#284231',
          900: '#223729',
        },
      },
    },
  },
  plugins: [],
};
