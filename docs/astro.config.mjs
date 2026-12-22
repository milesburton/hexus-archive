// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  integrations: [
    starlight({
      title: 'Hexus Archive docs',
      description: 'How Hexus Archive @ MilesBurton.com is built, run and moderated.',
      sidebar: [
        { label: 'Overview', slug: 'index' },
        {
          label: 'Guides',
          items: [
            { label: 'Run it locally', slug: 'guides/running-locally' },
            { label: 'Deploy and operate', slug: 'guides/deployment' },
            { label: 'Moderating', slug: 'guides/moderation' },
            { label: 'Administering', slug: 'guides/administration' },
            { label: 'Recovering old posts', slug: 'guides/archive-import' },
            { label: 'Original members', slug: 'guides/original-members' },
            { label: 'Look and community features', slug: 'guides/community' },
            { label: 'Background mosaic', slug: 'guides/background-mosaic' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'Architecture', slug: 'reference/architecture' },
            { label: 'Data model', slug: 'reference/data-model' },
            { label: 'Security', slug: 'reference/security' },
            { label: 'Accessibility', slug: 'reference/accessibility' },
            { label: 'Testing', slug: 'reference/testing' },
          ],
        },
      ],
    }),
  ],
});
