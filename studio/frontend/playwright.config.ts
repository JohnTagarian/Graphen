import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./tests/e2e', testMatch:'studio.spec.ts', workers:1, timeout:180_000,
 reporter:'list', outputDir:process.env.STUDIO_TEST_OUTPUT??'test-results',
 use:{baseURL:process.env.STUDIO_TEST_ORIGIN??'http://127.0.0.1:17300',viewport:{width:1440,height:1100},video:'on',trace:'on',actionTimeout:15000},
});
