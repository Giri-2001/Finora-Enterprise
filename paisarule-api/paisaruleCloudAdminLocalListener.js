"use strict";

// PAISARULE R58-G29-R9-D28
// Localhost-only listener composition.
// No database, secrets, or Resend configuration here.
// Never start automatically on require().

const http = require("node:http");

const HOST = "127.0.0.1";

function startCloudAdminLocalListener(options = {}) {
  if (options.enabled !== true) {
    throw Error("LOCAL_LISTENER_DISABLED");
  }

  if (process.env.RAILWAY_PROJECT_ID ||
      process.env.RAILWAY_ENVIRONMENT ||
      process.env.RAILWAY_SERVICE_ID) {
    throw Error("PRODUCTION_ENVIRONMENT_DENIED");
  }

  if (typeof options.gateway !== "function") {
    throw Error("LOCAL_GATEWAY_REQUIRED");
  }

  const port = options.port;

  if (!Number.isInteger(port) ||
      port < 0 ||
      port > 65535) {
    throw Error("INVALID_LOCAL_PORT");
  }

  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(
        req.url || "/",
        "http://localhost"
      ).pathname;

      const handled = await options.gateway(
        req,
        res,
        pathname
      );

      if (!handled && !res.headersSent) {
        const data = JSON.stringify({
          success: false,
          error: "NOT_FOUND"
        });

        res.writeHead(404, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Content-Length": Buffer.byteLength(data)
        });

        res.end(data);
      }
    } catch {
      if (!res.headersSent) {
        const data = JSON.stringify({
          success: false,
          error: "LOCAL_GATEWAY_UNAVAILABLE"
        });

        res.writeHead(503, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store"
        });

        res.end(data);
      } else {
        res.destroy();
      }
    }
  });

  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 3000;
  server.maxRequestsPerSocket = 50;

  return new Promise((resolve, reject) => {
    server.once("error", reject);

    server.listen(port, HOST, () => {
      server.removeListener("error", reject);

      const address = server.address();

      if (!address ||
          address.address !== HOST) {
        server.close();
        reject(Error("LOOPBACK_BIND_NOT_CONFIRMED"));
        return;
      }

      resolve(Object.freeze({
        server,
        host: HOST,
        port: address.port,
        close: () => new Promise((done, fail) => {
          server.close(error => {
            if (error) fail(error);
            else done();
          });

          server.closeIdleConnections?.();
        })
      }));
    });
  });
}

module.exports = Object.freeze({
  startCloudAdminLocalListener
});