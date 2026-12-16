"use strict";

const result =
  document.getElementById("result");

async function run() {

  if (!window.paisaruleNative) {
    result.textContent =
      "FAIL: Secure preload bridge unavailable";

    return;
  }

  result.textContent =
    "PASS: Secure preload bridge\n";

  const session =
    await window.paisaruleNative.sessionStatus();

  result.textContent +=
    "SESSION_STATUS=" +
    session.status + "\n";

  result.textContent +=
    "Checking actual Cloud Server...\n";

  const health =
    await window.paisaruleNative.connectivity();

  result.textContent +=
    "CLOUD_CONNECTIVITY=" +
    health.status + "\n";

  const passed =
    session.status === "NO_LOCAL_SESSION" &&
    health.success === true &&
    health.httpStatus === 200;

  result.textContent +=
    "R11_IPC_RESULT=" +
    (passed ? "PASS" : "FAIL");
}

run().catch(() => {
  result.textContent +=
    "\nR11_IPC_RESULT=FAIL";
});