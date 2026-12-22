import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'

export default defineConfig({
  site: 'https://allymurray.github.io',
  base: '/vboxkit',
  integrations: [
    starlight({
      title: 'VBoxKit',
      logo: { src: './public/favicon.svg', alt: '' },
      favicon: '/favicon.svg',
      expressiveCode: { defaultProps: { wrap: true } },
      customCss: ['./src/styles/custom.css'],
      components: { Hero: './src/components/Hero.astro' },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/AllyMurray/vboxkit' },
      ],
      editLink: { baseUrl: 'https://github.com/AllyMurray/vboxkit/edit/main/docs-site/' },
      sidebar: [
        {
          label: 'Getting started',
          items: [
            'getting-started/introduction',
            'getting-started/installation',
            'getting-started/quick-start',
          ],
        },
        {
          label: 'Guides',
          items: [
            'guides/recordings',
            'guides/telemetry',
            'guides/synchronisation',
            'guides/lap-timing',
            'guides/comparisons',
            'guides/exports',
            'guides/troubleshooting',
          ],
        },
        {
          label: 'API reference',
          items: [
            'api',
            'api/recordings',
            'api/telemetry',
            'api/timeline',
            'api/circuits',
            'api/laps',
            'api/performance',
            'api/exports',
            'api/errors',
          ],
        },
        {
          label: 'Examples',
          items: ['examples/speed-report', 'examples/camera', 'examples/sectors', 'examples/lap-export'],
        },
      ],
    }),
  ],
})
