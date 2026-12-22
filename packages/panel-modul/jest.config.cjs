module.exports = {
  testEnvironment: '<rootDir>/jest.environment.cjs',
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
  // The sources import each other as the built files do: `./address.js`, and the package by its name
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@skylab-kulubu/panel-modul$': '<rootDir>/src/index.ts',
  },
};
