import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist', { recursive: true });

await esbuild.build({
  entryPoints: ['src/content.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  outfile: 'dist/content.js',
  minify: true,
});

await esbuild.build({
  entryPoints: ['src/background.ts'],
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  outfile: 'dist/background.js',
  minify: true,
});

fs.copyFileSync('manifest.json', path.join('dist', 'manifest.json'));
console.log('Edge extension built to extension/dist');
