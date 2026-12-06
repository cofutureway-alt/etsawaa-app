export default {
  test: {
    globals: true,
    include: ["tests/native-suite.vitest.mjs"],
    testTimeout: 180_000,
  },
};
