import { defineConfig, mergeConfig } from 'vitest/config'
import unitConfig from '../vitest.config'

export default mergeConfig(unitConfig, defineConfig({
  test: {
    include: ['test/**/*.e2e-spec.ts'],
    fileParallelism: false,
    testTimeout: 15000,
  },
}))
