import fs from 'node:fs';
import path from 'node:path';
import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig, lazyPlugins } from 'vite-plus';

const localHaluvaPath = process.env.HALUVA_UI_LOCAL_PATH
    ? path.resolve(process.cwd(), process.env.HALUVA_UI_LOCAL_PATH)
    : null;
const hasLocalHaluva = Boolean(localHaluvaPath && fs.existsSync(localHaluvaPath));

export default defineConfig({
    resolve: {
        dedupe: ['react', 'react-dom'],
        alias:
            hasLocalHaluva && localHaluvaPath
                ? {
                      '@haluvatech/design-system/styles.css': path.join(localHaluvaPath, 'styles/index.css'),
                      '@haluvatech/design-system/tokens.css': path.join(localHaluvaPath, 'styles/tokens.css'),
                      '@haluvatech/design-system/react': path.join(localHaluvaPath, 'react/index.js'),
                      '@haluvatech/design-system/affect': path.join(localHaluvaPath, 'affect/react'),
                  }
                : undefined,
    },
    lint: {
        ignorePatterns: ['public/**', 'bootstrap/ssr/**', 'storage/**'],
        options: { denyWarnings: true, typeAware: true, typeCheck: true },
    },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        ignorePatterns: ['**/*.md', 'resources/views/**'],
    },
    plugins: lazyPlugins(() => [
        laravel({
            input: ['resources/css/app.css', 'resources/js/app.tsx'],
            refresh: false,
            detectTls: false,
        }),
        inertia(),
        react(),
        tailwindcss(),
    ]),
    server: {
        host: 'localhost',
        watch: { ignored: ['**/storage/**'] },
    },
});
