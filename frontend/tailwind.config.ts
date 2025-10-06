import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: '#222831',
        card:       '#30475E',
        textPrimary:'#F3F0FF',
        textMuted:  '#BFB8CC',
        accentStart:'#FF165D',
        accentEnd:  '#FF9A00',
        success:    '#4CCB8E',
        error:      '#FF5876'
      },
      fontFamily: {
        display: ['Poppins', 'sans-serif'],
        body: ['Inter', 'sans-serif']
      },
      boxShadow: {
        glow: '0 0 20px rgba(122,79,255,0.3)'
      },
      borderRadius: {
        xl2: '1rem'
      }
    }
  },
  plugins: []
};

export default config;
