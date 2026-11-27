import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('../src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    include: [
      'tests/adversarial/m2_challenger2_adversarial.test.ts',
      'tests/adversarial/m2_iter2_stress.test.ts',
      'tests/adversarial/m3_challenger1_stress.test.ts',
      'tests/adversarial/m4_challenger1_gen3_stress.test.ts',
    ],
  },
});
