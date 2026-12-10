/** @type {import('tailwindcss').Config} */
// The game used to load the Tailwind Play CDN, which downloads a ~400 KB script that
// rescans the whole document on every DOM mutation. This build-time config produces the
// same utility classes as a small static stylesheet, so the page renders in one pass.
export default {
  content: [
    './index.html',
    './mellow_miles_3d_lahore_scenic_driving_game_1.html',
    './src/**/*.js',
    './js/**/*.js'
  ],
  theme: {
    extend: {}
  },
  plugins: []
};
