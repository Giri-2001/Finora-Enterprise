"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ADMIN_HOST = "durgiri-admin.paisarule.com";

function createPrivateAdminBrowserRoute({
  directory,
  verifyAccess
}) {

  if (
    typeof directory !== "string" ||
    typeof verifyAccess !== "function"
  ) {
    throw Error("ADMIN_BROWSER_DEPENDENCIES");
  }

  const root = path.resolve(directory);
  const assets = new Map();

  assets.set("/", {
    body: fs.readFileSync(
      path.join(root, "index.html")
    ),
    type: "text/html; charset=utf-8"
  });

  assets.set("/favicon.png", {
    body: fs.readFileSync(
      path.join(root, "favicon.png")
    ),
    type: "image/png"
  });

  const assetDir = path.join(root, "assets");

  for (const item of fs.readdirSync(
    assetDir,
    {withFileTypes:true}
  )) {

    if (
      !item.isFile() ||
      !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(js|css|png|woff|woff2)$/.test(item.name)
    ) {
      throw Error("ADMIN_BROWSER_ASSET_INVALID");
    }

    assets.set("/assets/" + item.name, {
      body:fs.readFileSync(
        path.join(assetDir,item.name)
      ),
      type:({
        js:"text/javascript; charset=utf-8",
        css:"text/css; charset=utf-8",
        png:"image/png",
        woff:"font/woff",
        woff2:"font/woff2"
      })[path.extname(item.name).slice(1)]
    });
  }

  function reply(req,res,status,body,type) {

    const payload=Buffer.isBuffer(body)
      ? body
      : Buffer.from(body);

    res.writeHead(status,{

      "Content-Type":type,
      "Content-Length":payload.length,

      "Cache-Control":"private, no-store",
      "X-Content-Type-Options":"nosniff",
      "X-Frame-Options":"DENY",
      "Referrer-Policy":"no-referrer",
      "X-Robots-Tag":"noindex, nofollow, noarchive",

      "Content-Security-Policy":
        "default-src 'self'; " +
        "script-src 'self'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "connect-src 'self'; " +
        "img-src 'self' data:; " +
        "font-src 'self' data:; " +
        "object-src 'none'; " +
        "base-uri 'none'; " +
        "frame-ancestors 'none'; " +
        "form-action 'none';"
    });

    res.end(
      req.method==="HEAD"
        ? undefined
        : payload
    );

    return true;
  }

  return async function handle(req,res) {

    if (req.headers?.host !== ADMIN_HOST) {
      return false;
    }

    const asset = assets.get(req.url);

    if (!asset) return false;

    if (
      req.method !== "GET" &&
      req.method !== "HEAD"
    ) {
      return reply(
        req,res,405,
        '{"success":false,"error":"METHOD_NOT_ALLOWED"}',
        "application/json; charset=utf-8"
      );
    }

    let allowed = false;

    try {

      allowed =
        (await verifyAccess(req)) === true;

    } catch {

      allowed = false;
    }

    if (!allowed) {

      return reply(
        req,res,403,
        '{"success":false,"error":"ADMIN_ACCESS_DENIED"}',
        "application/json; charset=utf-8"
      );
    }

    return reply(
      req,res,200,asset.body,asset.type
    );
  };
}

module.exports = Object.freeze({
  createPrivateAdminBrowserRoute
});