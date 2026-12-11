// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Always use production URL for SEO purposes (sitemap, canonical URLs, etc.)
const productionSite = 'https://www.sergiocontegiacomo.it';

// https://astro.build/config
export default defineConfig({
    site: productionSite,
    trailingSlash: 'never',
    output: 'server',
    // Astro's CSRF check compares Origin with the internal (proxied) URL and blocks
    // legit requests: an explicit hostname-based check lives in src/middleware.ts.
    security: { checkOrigin: false },
    adapter: node({ mode: 'standalone' }),
    // Tailwind gira via PostCSS (postcss.config.cjs + @tailwind in src/styles/base.css)
    integrations: [],
    scopedStyleStrategy: 'where',
    vite: {
      ssr: {
        external: ['postgres', '@aws-sdk/client-s3'],
      },
    },
});