import { defineConfig } from 'vitest/config'

// Fast checks never install a project or start a Vite server. New test files
// outside these families remain in integration and always run in the full suite.
const unitFiles = ['test/{action-access,action-dispatch,client-api,client-bundle,choice-reasons,conversation,conversation-context,current-state,capabilities,host,i18n,install-failure,linux-browser-deps,markdown,memory-retry,package-manager,preferences,project-profiles,request,routes,session-resolution,start-tool,status-access,store-home,synthesis-host,tool-result,blind-view,history,history-cache,record-validation,styles,timing,trace,windows-compat,decision-workbench,recipes}.test.ts']

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: unitFiles } },
      { test: { name: 'integration', include: ['test/**/*.test.ts'], exclude: unitFiles } },
    ],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Each comparison starts two real installs, builds and servers. Keep heavy
    // files separate so OS identity queries can run on shared two-core runners.
    fileParallelism: false,
    maxConcurrency: 2,
    // Tests create their own mocks. Automatic clearing can erase another
    // concurrent test's still-active boundary observation in Vitest 5.
    clearMocks: false,
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts', 'src/host/**/*.ts'],
      exclude: ['src/core/index.ts'],
      reporter: ['text-summary', 'json-summary'],
    },
  },
})
