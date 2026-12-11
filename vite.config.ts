import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// The web app lives in web/ and is built into dist/web, which the Node server serves.
export default defineConfig({
  root: "web",
  publicDir: "public",
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    assetsInlineLimit: 0, // no data: URLs, keeps the CSP simple
    // The question chunk alone is about 900 kB raw (2663 questions, 210 kB gzip); the app code stays far below.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // The question catalogue (M12, about 2700 questions) in a chunk of its own: a content
        // release does not change the app code's file and the other way round, so the service
        // worker downloads only what changed.
        manualChunks: (id) => (id.includes("/content/questions.json") ? "questions" : undefined),
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script", // external registerSW.js, no inline script (CSP)
      includeAssets: ["icons/*.png", "icons/*.svg", "theme-init.js", "push-sw.js", "neutral-*.webmanifest"],
      manifest: {
        id: "/",
        name: "miteinander",
        short_name: "miteinander",
        description: "Eine Frage am Tag, getrennt antworten, gemeinsam aufdecken.",
        lang: "de",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#fff8f5",
        theme_color: "#c4432f",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,woff2,webmanifest}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [], // never cache API responses (A-02)
        importScripts: ["/push-sw.js"], // daily reminder (M9, F-12)
      },
    }),
  ],
});
