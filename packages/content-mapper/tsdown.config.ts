import type { UserConfig } from 'tsdown'
import { defineConfig } from 'tsdown'

const tsdownConfig: UserConfig = defineConfig({
  entry: {
    index: 'src/index.ts',
    server: 'src/server.ts',
  },
})
export default tsdownConfig
