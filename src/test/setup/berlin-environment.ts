import { TestEnvironment } from 'jest-environment-jsdom';

/**
 * The browser of someone abroad: the process runs on Berlin's clock while the file's tests run.
 * A test file cannot do it itself, since Jest gives it a copy of `process.env`. Named in the
 * file's first comment: `@jest-environment ./src/test/setup/berlin-environment.ts`.
 */
export default class BerlinEnvironment extends TestEnvironment {
  private readonly zone = process.env.TZ;

  async setup() {
    process.env.TZ = 'Europe/Berlin';
    await super.setup();
  }

  async teardown() {
    await super.teardown();
    if (this.zone === undefined) delete process.env.TZ;
    else process.env.TZ = this.zone;
  }
}
