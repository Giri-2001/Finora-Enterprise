"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "nativeCloudMain.R139.cjs"),
  "utf8"
);

// Execute the actual production callback, not a duplicate.
const callbacks = [...source.matchAll(
  /\(success,\s*failureReason\)\s*=>\s*\{[\s\S]*?finish\(\{\s*success:\s*submitted,\s*submitted,\s*cancelled\s*\}\);\s*\}/g
)];

assert.equal(
  callbacks.length,
  1,
  "Production Print callback must be unique"
);

function invoke(success, reason) {
  const results = [];
  const warnings = [];

  const context = vm.createContext({
    finish(value) {
      results.push(JSON.parse(JSON.stringify(value)));
    },
    console: {
      warn(...args) {
        warnings.push(args);
      }
    }
  });

  const callback = vm.runInContext(
    "(" + callbacks[0][0] + ")",
    context,
    { timeout: 1000 }
  );

  callback(success, reason);

  assert.equal(results.length, 1);

  return {
    result: results[0],
    warnings
  };
}

const cases = [
  ["successful submission", true, undefined,
    true, false, 0],

  ["successful submission ignores stale reason",
    true, "Print job canceled", true, false, 0],

  ["Electron cancellation", false,
    "Print job canceled", false, true, 0],

  ["British spelling cancellation", false,
    "Print job cancelled", false, true, 0],

  ["short cancellation", false,
    "canceled", false, true, 0],

  ["case insensitive cancellation", false,
    "CANCELLED", false, true, 0],

  ["whitespace cancellation", false,
    "  Print job canceled  ", false, true, 0],

  ["printer unavailable", false,
    "No printers available", false, false, 1],

  ["invalid printer settings", false,
    "Invalid printer settings", false, false, 1],

  ["unknown failure", false,
    undefined, false, false, 1],

  ["null failure reason", false,
    null, false, false, 1],

  ["object failure reason", false,
    { privateData: "synthetic-secret" },
    false, false, 1],

  ["string success rejected", "true",
    undefined, false, false, 1],

  ["numeric success rejected", 1,
    undefined, false, false, 1],

  ["undefined success rejected", undefined,
    undefined, false, false, 1],

  ["unrelated cancellation text rejected", false,
    "Unexpected error: canceled",
    false, false, 1]
];

for (const [
  name, success, reason,
  submitted, cancelled, warningCount
] of cases) {
  test(name, () => {
    const actual = invoke(success, reason);

    assert.deepEqual(actual.result, {
      success: submitted,
      submitted,
      cancelled
    });

    assert.equal(
      actual.warnings.length,
      warningCount
    );

    if (warningCount) {
      assert.deepEqual(actual.warnings[0], [
        "PAISARULE_PRINT_SUBMISSION_FAILED"
      ]);
    }
  });
}

test("failure diagnostics do not expose raw data", () => {
  const actual = invoke(
    false,
    "synthetic-secret-token"
  );

  assert.equal(
    JSON.stringify(actual.warnings)
      .includes("synthetic-secret-token"),
    false
  );
});