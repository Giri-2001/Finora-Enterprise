"use strict";

// PAISARULE D515-R86
// Local HTTP denial tests only.
// No DATABASE_URL, Railway connection, or credentials.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const { spawn } = require("node:child_process");

const ROUTE = "/registration/automatic/submit";

async function availablePort() {
  const server = net.createServer();

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const port = server.address().port;

  await new Promise((resolve) => server.close(resolve));

  return port;
}

function request(port, method = "POST") {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: ROUTE,
      timeout: 1500,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "2"
      }
    }, (res) => {
      let data = "";

      res.setEncoding("utf8");

      res.on("data", chunk => {
        data += chunk;

        if (data.length > 8192) {
          req.destroy(new Error("RESPONSE_TOO_LARGE"));
        }
      });

      res.on("end", () => {
        try {
          resolve({
            statusCode: res.statusCode,
            body: JSON.parse(data)
          });
        } catch (error) {
          reject(error);
        }
      });
    });

    req.on("error", reject);

    req.on("timeout", () => {
      req.destroy(new Error("HTTP_REQUEST_TIMEOUT"));
    });

    req.end("{}");
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runCase(label, overrides, expectedError) {
  const port = await availablePort();

  // Deliberate allowlist: no inherited database,
  // cloud credentials, PGOPTIONS, or Node startup hooks.
  const env = {
    PORT: String(port),
    HOST: "127.0.0.1",
    NODE_ENV: "test"
  };

  for (const name of [
    "SystemRoot",
    "WINDIR",
    "Path",
    "PATH",
    "TEMP",
    "TMP"
  ]) {
    if (process.env[name]) {
      env[name] = process.env[name];
    }
  }

  Object.assign(env, overrides);

  assert.equal(
    Object.prototype.hasOwnProperty.call(env, "DATABASE_URL"),
    false
  );

  const child = spawn(
    process.execPath,
    ["server.js"],
    {
      cwd: process.cwd(),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    }
  );

  let diagnostic = "";

  function capture(chunk) {
    diagnostic += String(chunk).slice(0, 1024);
    diagnostic = diagnostic.slice(-2048);
  }

  child.stdout.on("data", capture);
  child.stderr.on("data", capture);

  try {
    let response = null;
    let lastError = null;

    for (let attempt = 0; attempt < 50; attempt++) {
      if (child.exitCode !== null) {
        throw new Error(
          "LOCAL_SERVER_EXITED: " + diagnostic
        );
      }

      try {
        response = await request(port);
        break;
      } catch (error) {
        lastError = error;
        await sleep(100);
      }
    }

    if (!response) {
      throw new Error(
        "LOCAL_SERVER_NOT_READY: " +
        (lastError ? lastError.message : "UNKNOWN")
      );
    }

    assert.equal(response.statusCode, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error, expectedError);

    console.log("PASS: " + label);
    console.log("HTTP_STATUS=503");
    console.log("ERROR=" + response.body.error);

  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      let closeObserved = false;

      const closed = new Promise(resolve => {
        child.once("close", () => {
          closeObserved = true;
          resolve();
        });
      });

      if (!child.kill()) {
        throw new Error("R86_CHILD_KILL_REJECTED");
      }

      await Promise.race([
        closed,
        sleep(3000)
      ]);

      if (
        !closeObserved ||
        (
          child.exitCode === null &&
          child.signalCode === null
        )
      ) {
        child.kill();
        throw new Error("R86_CHILD_CLEANUP_UNCONFIRMED");
      }
    }
  }
}

test(
  "R86-A default automatic route disabled",
  { timeout: 15000 },
  async () => {
    await runCase(
      "DEFAULT_DISABLED",
      {},
      "AUTOMATIC_REGISTRATION_DISABLED"
    );
  }
);

test(
  "R86-B feature flag cannot bypass missing database",
  { timeout: 15000 },
  async () => {
    await runCase(
      "FLAG_WITHOUT_DATABASE_DENIED",
      {
        PAISARULE_REGISTRATION_AUTOMATIC_LOCAL_ENABLED: "1"
      },
      "AUTOMATIC_REGISTRATION_DISABLED"
    );
  }
);

test(
  "R86-C simulated Railway environment denied",
  { timeout: 15000 },
  async () => {
    await runCase(
      "SIMULATED_RAILWAY_DENIED",
      {
        RAILWAY_PROJECT_ID: "R86_SIMULATION_ONLY",
        RAILWAY_ENVIRONMENT_ID: "R86_SIMULATION_ONLY",
        PAISARULE_REGISTRATION_AUTOMATIC_LOCAL_ENABLED: "1"
      },
      "REGISTRATION_SERVICE_NOT_READY"
    );
  }
);