const { TestEnvironment } = require('jest-environment-node');

// Jest's testTimeout does not cover environment events, so a hung app.close() would stall the whole shard.
const CLEANUP_TIMEOUT_MS = 60_000;

class ToolJetTestEnvironment extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    this.testPath = context.testPath;
  }

  async handleTestEvent(event) {
    if (event.name !== 'run_finish' || !this.global.tooljetTestCleanup) return;

    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Test app cleanup did not finish in ${CLEANUP_TIMEOUT_MS}ms: ${this.testPath}`)),
        CLEANUP_TIMEOUT_MS
      );
    });
    try {
      await Promise.race([this.global.tooljetTestCleanup(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}

module.exports = ToolJetTestEnvironment;
