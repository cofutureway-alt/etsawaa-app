import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { promisify } from "node:util";

test("Node test suite", async () => {
  // Native tests use node:test features such as nested subtests.
  const files = (await readdir(new URL("./", import.meta.url)))
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => "tests/" + name);
  function summary(output) {
    const lines = output.trimEnd().split("\n");
    const start = lines.findIndex((line) => /\btests \d+$/.test(line));
    return start === -1 ? output : lines.slice(start).join("\n");
  }

  try {
    const { stdout } = await promisify(execFile)(process.execPath, [
      "--import", "tsx", "--test", "--test-concurrency=4", "--test-reporter=spec", ...files,
    ], { maxBuffer: 4 * 1024 * 1024 });
    console.log(summary(stdout));
  } catch (error) {
    throw new Error(summary(error.stdout || error.message));
  }
});
