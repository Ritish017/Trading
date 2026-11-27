/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    server: {
        port: 5173,
        host: true,
        proxy: {
            '/api/dexpaprika': {
                target: 'https://api.dexpaprika.com',
                changeOrigin: true,
                rewrite: function (path) { return path.replace(/^\/api\/dexpaprika/, ''); },
                secure: false,
            },
            '/api/geckoterminal': {
                target: 'https://api.geckoterminal.com/api/v2',
                changeOrigin: true,
                rewrite: function (path) { return path.replace(/^\/api\/geckoterminal/, ''); },
                secure: false,
            },
            '/api/dexscreener': {
                target: 'https://api.dexscreener.com',
                changeOrigin: true,
                rewrite: function (path) { return path.replace(/^\/api\/dexscreener/, ''); },
                secure: false,
            },
        },
    },
    test: {
        globals: true,
        environment: 'happy-dom',
        include: [
            'src/**/*.{test,spec}.{ts,tsx}',
            'tests/adversarial/m2_challenger2_adversarial.test.ts',
            'tests/adversarial/m3_challenger1_stress.test.ts',
            'tests/adversarial/m4_challenger1_gen3_stress.test.ts',
            'tests/adversarial/m4_challenger2_gen3_adversarial.test.tsx',
        ],
    },
});
