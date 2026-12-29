import { defineConfig } from 'vitest/config';

// Some tests run Git many times over, which takes a while on a busy Windows machine.
export default defineConfig({ test: { testTimeout: process.platform === 'win32' ? 20_000 : 5_000 } });
