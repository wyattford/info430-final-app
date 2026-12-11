// Builds the website (everything in src/) into build/, which server.js serves.
// `npm run dev` also runs a live-reloading copy on http://localhost:5173 that passes /api
// requests on to the Express server.
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import tailwindcss from '@tailwindcss/vite';
import Icons from 'unplugin-icons/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '..', '') // the .env file in the main folder;
  return {
    plugins: [
      tailwindcss(),
      // The site runs in the browser only (see src/routes/+layout.js). Every page address is
      // answered with build/200.html, and the browser then shows the right page.
      sveltekit({ adapter: adapter({ fallback: '200.html' }) }),
      // The UI components use Solar icons, written as imports like '~icons/solar/star-bold'.
      Icons({ compiler: 'svelte' }),
    ],
    server: {
      proxy: { '/api': `http://localhost:${env.PORT || 3000}` },
    },
  };
});
