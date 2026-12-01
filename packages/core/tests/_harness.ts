// Tests are plain tsx scripts with node:assert. `test` only adds a name to a
// failure; the first failing assertion ends the file with a non-zero exit.

export function test(name: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.error(`  FAILED: ${name}`);
    throw e;
  }
}
