import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Não limpa o terminal: assim vês os erros do Rust e do Vite juntos
  clearScreen: false,
  server: {
    // O Tauri espera exatamente esta porta (ver devUrl em src-tauri/tauri.conf.json)
    port: 5173,
    strictPort: true,
    // Só para o modo web: /api/* vai para o servidor Express.
    // No desktop o React fala diretamente com o Rust e este proxy não é usado.
    proxy: { "/api": "http://localhost:3001" },
  },
});
