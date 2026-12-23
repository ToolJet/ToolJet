/**
 * Logs the Jest parent's memory. --logHeapUsage only covers the worker, while v8 coverage
 * for every spec accumulates in the parent until the run ends.
 */
const { writeSync } = require('fs');

const toMB = (bytes) => Math.round(bytes / 1024 / 1024);

class ParentMemoryReporter {
  onRunStart() {
    // On exit, so the peak includes the coverage merge. console.log output is lost at this point.
    process.once('exit', () => {
      writeSync(1, `[jest parent] peak RSS ${toMB(process.resourceUsage().maxRSS * 1024)} MB\n`);
    });
  }

  onTestResult() {
    console.log(`[jest parent] RSS ${toMB(process.memoryUsage().rss)} MB`);
  }
}

module.exports = ParentMemoryReporter;
