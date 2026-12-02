import { defineConfig } from "vite";

// base "./" agar hasil build bisa dipasang di GitHub Pages (subpath) maupun Netlify/Vercel.
export default defineConfig({
  base: "./",
  server: { host: true },
});
