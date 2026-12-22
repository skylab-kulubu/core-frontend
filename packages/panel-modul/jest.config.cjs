module.exports = {
  testEnvironment: '<rootDir>/jest.environment.cjs',
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
  // The next/* stand-ins import the package by its name
  moduleNameMapper: {
    '^@skylab-kulubu/panel-modul$': '<rootDir>/src/index.ts',
  },
};
