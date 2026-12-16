import {
  createOwnerLoginGateway as recovery0
} from "./nativeRecoveryForwarder0.mjs";

import {
  createOwnerLoginGateway as recovery1
} from "./nativeRecoveryForwarder1.mjs";

import {
  createOwnerLoginGateway as recovery2
} from "./nativeRecoveryForwarder2.mjs";

import {
  createRegistrationWorker
} from "./nativeRegistrationGateway.mjs";

const HOST =
  "https://native-api.paisarule.com";

const PREFIX = "/native/v1";

const paths = Object.freeze([

  "/owner/auth/recovery/request",

  "/owner/auth/recovery/verify",

  "/owner/auth/recovery/reset",

  "/registration/username-availability",

  "/registration/intents",

  "/registration/otp/send",

  "/registration/otp/verify",

  "/registration/applications/submit"
]);

const allowed = new Set(
  paths.map(path => PREFIX + path)
);

const forbiddenHeaders = [

  "cookie",

  "origin",

  "referer",

  "sec-fetch-site",

  "cf-worker",

  "content-encoding",

  "transfer-encoding"
];

function reply(code,status) {

  return new Response(

    JSON.stringify({

      success:false,

      status
    }),

    {

      status:code,

      headers:{

        "Content-Type":"application/json; charset=utf-8",

        "Cache-Control":"no-store",

        "X-Content-Type-Options":"nosniff",

        "Referrer-Policy":"no-referrer"
      }
    }
  );
}

function validIp(value) {

  if (

    typeof value !== "string" ||

    value.length > 45 ||

    value.trim() !== value ||

    !/^[0-9a-f:.]+$/i.test(value)

  ) {

    return false;
  }

  if (value.includes(":")) {

    try {

      const host = new URL(
        "https://["+value+"]/"
      ).hostname;

      return host !==
        "[2a06:98c0:3600::103]";

    } catch {

      return false;
    }
  }

  const parts = value.split(".");

  return parts.length === 4 &&

    parts.every(part =>

      /^(0|[1-9][0-9]{0,2})$/.test(part) &&

      Number(part) <= 255
    );
}

export function isAccountPath(path) {

  return allowed.has(path);
}

export function createAccountGateway({

  upstreamFetch = globalThis.fetch

} = {}) {

  const recovery = new Map([

    [
      PREFIX+paths[0],
      recovery0({upstreamFetch})
    ],

    [
      PREFIX+paths[1],
      recovery1({upstreamFetch})
    ],

    [
      PREFIX+paths[2],
      recovery2({upstreamFetch})
    ]
  ]);

  const registration =
    createRegistrationWorker(upstreamFetch);

  async function handle(request,env = {}) {

    try {

      if (!(request instanceof Request)) {

        return reply(400,"INVALID_REQUEST");
      }

      const url = new URL(request.url);

      if (

        url.origin !== HOST ||

        url.username ||

        url.password ||

        url.hash ||

        !allowed.has(url.pathname)

      ) {

        return reply(404,"ROUTE_NOT_FOUND");
      }

      if (

        env.PAISARULE_NATIVE_ENABLED !== "1" ||

        env.PAISARULE_NATIVE_ACCOUNT_RELEASE_APPROVED
          !== "1"

      ) {

        return reply(503,"ACCOUNT_GATEWAY_DISABLED");
      }

      if (

        forbiddenHeaders.some(
          name => request.headers.has(name)
        )

      ) {

        return reply(403,"INGRESS_DENIED");
      }

      if (

        !request.cf ||

        typeof request.cf.colo !== "string" ||

        !/^[A-Z]{3}$/.test(request.cf.colo) ||

        !validIp(
          request.headers.get("cf-connecting-ip")
        )

      ) {

        return reply(403,"UNVERIFIED_INGRESS");
      }

      const username =

        url.pathname === PREFIX+paths[3];

      if (

        request.method !==

        (username ? "GET" : "POST")

      ) {

        return reply(405,"METHOD_NOT_ALLOWED");
      }

      if (!username && url.search) {

        return reply(400,"INVALID_REQUEST");
      }

      const needsBearer = [

        PREFIX+paths[5],

        PREFIX+paths[6]

      ].includes(url.pathname);

      const authorization =
        request.headers.get("authorization");

      if (needsBearer) {

        if (

          !/^Bearer [a-f0-9]{64}$/.test(
            authorization || ""
          )

        ) {

          return reply(
            400,"INVALID_AUTHORIZATION"
          );
        }

      } else if (authorization !== null) {

        return reply(
          400,"UNEXPECTED_AUTHORIZATION"
        );
      }

      const handler = recovery.get(
        url.pathname
      );

      if (handler) {

        return await handler(request,env);
      }

      return await registration.fetch(
        request,env
      );

    } catch {

      return reply(
        503,"ACCOUNT_GATEWAY_UNAVAILABLE"
      );
    }
  }

  return Object.freeze({handle});
}