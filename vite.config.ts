import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// BASE_PATH: ruta donde se publica (p. ej. /<ruta-secreta>/). Por defecto, rutas relativas.
export default defineConfig({
  base: process.env.BASE_PATH || './',
  plugins: [react()],
});
