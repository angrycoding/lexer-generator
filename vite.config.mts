import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
	base: '/lexer-generator/',
	plugins: [react()],
	build: { outDir: 'build' }
});
