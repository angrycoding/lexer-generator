// Builds the npm package, the demo page has its own vite.config.mts
import { defineConfig } from 'vite';

export default defineConfig({
	publicDir: false,
	build: {
		ssr: true,
		outDir: 'dist',
		target: 'node18',
		rollupOptions: {
			input: { index: 'npm/index.ts', cli: 'npm/cli.ts' }
		}
	}
});
