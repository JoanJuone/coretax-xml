import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    target: 'es2020',
  },
  {
    entry: ['src/cli.ts'],
    format: ['esm'],
    target: 'es2020',
  },
])
