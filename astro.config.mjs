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
    // CSRF origin check (Astro 5) blocks multipart POST if Origin ≠ site; common behind proxy or www/apex.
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