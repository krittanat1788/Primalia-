/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Cinzel', 'Noto Sans Thai', 'serif'],
        sans: ['Noto Sans Thai', 'system-ui', 'sans-serif'],
      },
      colors: {
        parchment: '#ede3d2',
        ink: '#1a1613',
        wood: '#3a2b20',
        ember: '#d97736',
        moss: '#5d7a4c',
        amberGem: '#f59e0b',
      },
      cursor: {
        pointer: 'var(--cursor-pointer)',
        move: 'var(--cursor-move)',
        'not-allowed': 'var(--cursor-denied)',
      },
    },
  },
  plugins: [],
};
