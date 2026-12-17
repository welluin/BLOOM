import { defineConfig } from "vite";
import { cpSync } from "node:fs";
export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "bloom-art-copy",
      closeBundle() {
        cpSync("assets", "dist/assets", {
          recursive: true,
          filter: (p) => !p.endsWith("_atlas.png"),
        });
        cpSync("maps", "dist/maps", {
          recursive: true,
          filter: (p) => !p.endsWith(".mjs"),
        });
      },
    },
  ],
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 1700,
    rollupOptions: { output: { manualChunks: { phaser: ["phaser"] } } },
  },
});
