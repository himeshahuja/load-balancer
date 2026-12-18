import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from https://himeshahuja.github.io/load-balancer/
export default defineConfig({
  base: '/load-balancer/',
  plugins: [react()],
});
