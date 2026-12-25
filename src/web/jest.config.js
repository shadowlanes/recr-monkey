/** @type {import('jest').Config} */
const config = {
  preset: 'ts-jest',
  testPathIgnorePatterns: [
    '<rootDir>/node_modules/',
    '<rootDir>/e2e/', // Playwright specs: run with `npm run e2e`
  ],
};

module.exports = config;
