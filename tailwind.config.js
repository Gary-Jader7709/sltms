/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50:'#eef4ff',100:'#d9e6ff',200:'#bcd2ff',300:'#8eb4ff',400:'#598bfc',500:'#3366f2',600:'#1f4ad6',700:'#1a3aad',800:'#1b348b',900:'#1b2f6e',950:'#121d45' },
      },
      fontFamily: { sans: ['"Noto Sans TC"', '"PingFang TC"', '"Microsoft JhengHei"', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
