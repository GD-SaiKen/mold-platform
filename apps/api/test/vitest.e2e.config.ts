import { resolve } from 'node:path'
import { config } from 'dotenv'
import { defineConfig, mergeConfig } from 'vitest/config'
import { sharedConfig } from '../vitest.config'

config({ path: resolve(__dirname, '../../../.env'), quiet: true })

export default mergeConfig(sharedConfig, defineConfig({
  test: {
    include: ['test/**/*.e2e-spec.ts'],
    fileParallelism: false,
    testTimeout: 15000,
  },
}))
