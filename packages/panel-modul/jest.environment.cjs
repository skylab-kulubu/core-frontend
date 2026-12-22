const { TestEnvironment } = require('jest-environment-jsdom');

/** jsdom without a browser's fetch classes; Node's are the same ones. */
module.exports = class extends TestEnvironment {
  async setup() {
    await super.setup();
    Object.assign(this.global, { Headers, Response });
  }
};
