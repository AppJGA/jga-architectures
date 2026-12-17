import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/',
  // Version en ligne, lue par « Gestion de l'application » : le commit que
  // Vercel construit (vide en local) et la date de construction
  define: {
    'import.meta.env.VITE_COMMIT': JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7)),
    'import.meta.env.VITE_CONSTRUIT_LE': JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'Logo_JGA_Archi.jpg', 'logo-jga.svg',
        'icons/icon-16.png', 'icons/icon-32.png',
        'icons/icon-152.png', 'icons/icon-167.png', 'icons/icon-180.png',
        'icons/icon-192.png', 'icons/icon-512.png',
        'icons/icon-192-maskable.png', 'icons/icon-512-maskable.png',
      ],
      manifest: {
        name: 'JGA Espace Collaborateur',
        short_name: 'JGA',
        description: 'Espace collaborateur Jacques Gerbe & Associés Architectures',
        lang: 'fr',
        // Barre de titre de la fenêtre installée : l'encre de la charte.
        theme_color: '#1F1B17',
        background_color: '#FAF7F2',
        display: 'standalone',
        orientation: 'any',
        scope: '/',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // Déclarées séparément : une icône « maskable » est rognée par le
          // système (cercle, carré arrondi…). Seules celles qui réservent une
          // marge de sécurité peuvent porter ce rôle — l'icône « any », cadrée
          // au plus juste, y perdrait ses bords.
          { src: '/icons/icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Notifications de la bulle « Facturation » (push, appui) : Workbox
        // ne les gère pas, ce petit fichier de public/ s'en charge
        importScripts: ['/push-sw.js'],
        navigateFallback: '/index.html',
        // Liens courts des PDF diffusés (/pdf/<code>) et fonctions serveur :
        // jamais l'app à leur place, même installée
        navigateFallbackDenylist: [/^\/api\//, /^\/pdf\//],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg}'],
        // Le décodeur HEIC du convertisseur (3 Mo) et le convertisseur DWG de
        // l'état des lieux (LibreDWG, ≈ 8 Mo avec son .wasm, jamais préchargé)
        // ne servent qu'au bureau : les précharger alourdirait chaque
        // installation de l'app, iPad compris.
        globIgnores: ['**/heic-to-*.js', '**/libredwg-web-*.js'],
        // Hors ligne (chantier) : chaque page consultée avec du réseau reste
        // lisible sans. Le réseau d'abord ; s'il manque, ou ne répond pas en
        // 6 s (une barre de réseau), la dernière réponse gardée. 45 jours et
        // 4 000 réponses : une page d'affaire en fait une vingtaine. Les liens
        // signés (photos, PDF) changent à chaque fois : inutile de les garder,
        // la visite emportée a ses propres images (horsLigne/images.js).
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname.includes('supabase.co') && url.pathname.startsWith('/storage/v1/object/public/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'supabase-images',
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Les lectures de synchronisation avec Notion (alias `synchro_id`)
            // passent toujours par le réseau : une réponse gardée leur ferait
            // voir un état ancien et annulerait les gestes de l'utilisateur.
            urlPattern: ({ url }) => url.hostname.includes('supabase.co') && !url.pathname.startsWith('/storage/')
              && !(url.searchParams.get('select') ?? '').includes('synchro_id'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-api',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 45 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
  },
})
