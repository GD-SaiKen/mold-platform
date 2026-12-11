import { defineConfig, mergeConfig } from 'vitest/config'
import { sharedConfig } from '../vitest.config'

export default mergeConfig(sharedConfig, defineConfig({
  test: {
    include: ['test/**/*.e2e-spec.ts'],
    fileParallelism: false,
    testTimeout: 15000,
  },
}))
