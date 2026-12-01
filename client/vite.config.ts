import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Evita CORS em desenvolvimento: /api/* vai para o servidor Express
    proxy: { "/api": "http://localhost:3001" },
  },
});
