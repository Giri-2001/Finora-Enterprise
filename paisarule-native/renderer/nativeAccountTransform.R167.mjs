import { polishRecovery } from "./nativeRecoveryPolish.R196B.mjs";
import ts from "typescript";

const RECOVERY =
  "PaisaruleCloudPasswordRecovery.D521.tsx";

const REGISTRATION =
  "paisaruleRegistrationLocalClient.ts";

function parse(source,file) {

  const ast=ts.createSourceFile(

    file,

    source,

    ts.ScriptTarget.Latest,

    true,

    file.endsWith(".tsx")
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS
  );

  if (ast.parseDiagnostics.length) {

    throw Error("NATIVE_ACCOUNT_SYNTAX_INVALID");
  }

  return ast;
}

function findNodes(ast,predicate) {

  const matches=[];

  function visit(node) {

    if (predicate(node)) {

      matches.push(node);
    }

    ts.forEachChild(node,visit);
  }

  visit(ast);

  return matches;
}

function one(matches,label) {

  if (matches.length!==1) {

    throw Error(
      label+"_COUNT_"+matches.length
    );
  }

  return matches[0];
}

function replaceBody(source,node,body,file) {

  const transformed=

    source.slice(0,node.getStart())+

    body+

    source.slice(node.end);

  parse(transformed,file);

  return transformed;
}

export function transformRecovery(source) {

  const ast=parse(source,RECOVERY);

  const fn=one(

    findNodes(ast,node=>

      ts.isFunctionDeclaration(node) &&

      node.name?.text==="call" &&

      node.body &&

      node.parameters.length===2 &&

      node.parameters[0].name.getText(ast)
        ==="operation" &&

      node.parameters[1].name.getText(ast)
        ==="payload"
    ),

    "RECOVERY_CALL"
  );

  const original=fn.body.getText(ast);

  if (

    !original.includes(
      "RECOVERY_BASE + operation"
    ) ||

    !original.includes("await fetch(") ||

    !original.includes("!enabled")

  ) {

    throw Error(
      "RECOVERY_NETWORK_CONTRACT_CHANGED"
    );
  }

  const body=`{
    if (!enabled) {
      throw new Error("UNAVAILABLE");
    }

    if (
      !(
        (
          window.location.protocol === "paisarule-app:" &&
          window.location.hostname === "app"
        ) ||
        (
          window.location.protocol === "https:" &&
          window.location.hostname === "localhost" &&
          window.location.origin === "https://localhost"
        )
      ) ||
      window.location.port !== "" ||
      window.top !== window ||
      !window.isSecureContext ||
      !["/index.html","/"].includes(
        window.location.pathname
      )
    ) {
      throw new Error("UNAVAILABLE");
    }

    const bridge = (
      window as unknown as {
        paisaruleNativeAccount?: {
          requestRecovery:
            (input:Record<string,string>) =>
              Promise<{code:number;data:RecoveryResponse}>;
          verifyRecovery:
            (input:Record<string,string>) =>
              Promise<{code:number;data:RecoveryResponse}>;
          resetPassword:
            (input:Record<string,string>) =>
              Promise<{code:number;data:RecoveryResponse}>;
        };
      }
    ).paisaruleNativeAccount;

    if (!bridge) {
      throw new Error("UNAVAILABLE");
    }

    const body = JSON.stringify(payload);

    if (new TextEncoder().encode(body).length > 1024) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }

    const controller = new AbortController();

    pending.current = controller;

    const timer = window.setTimeout(
      () => controller.abort(),
      25000
    );

    try {

      const response = await new Promise<{
        code:number;
        data:RecoveryResponse;
      }>((resolve,reject) => {

        const abort = () => {

          cancelNativeRecovery();

          reject(new Error("RECOVERY_UNAVAILABLE"));
        };

        controller.signal.addEventListener(
          "abort",abort,{once:true}
        );

        if (controller.signal.aborted) {
          abort();
          return;
        }

        const request =
          operation === "request"
            ? bridge.requestRecovery(payload)
            : operation === "verify"
              ? bridge.verifyRecovery(payload)
              : bridge.resetPassword(payload);

        request.then(
          value => {
            controller.signal.removeEventListener(
              "abort",abort
            );
            resolve(value);
          },
          error => {
            controller.signal.removeEventListener(
              "abort",abort
            );
            reject(error);
          }
        );
      });

      if (
        !response ||
        !Number.isInteger(response.code) ||
        response.code < 200 ||
        response.code >= 300 ||
        !response.data ||
        typeof response.data !== "object" ||
        controller.signal.aborted
      ) {
        throw new Error("RECOVERY_UNAVAILABLE");
      }

      return response.data;

    } catch (error) {

      cancelNativeRecovery();

      throw error;

    } finally {

      window.clearTimeout(timer);

      if (pending.current === controller) {
        pending.current = null;
      }
    }
  }`;

  const transformed=replaceBody(

    source,

    fn.body,

    body,

    RECOVERY
  );

  const cleanupAnchor=
    "      alive.current = false;\n\n"+
    "      pending.current?.abort();";

  const cleanupReplacement=
    cleanupAnchor+
    "\n      cancelNativeRecovery();";

  if (
    transformed.split(cleanupAnchor).length!==2
  ) {

    throw Error(
      "RECOVERY_POPUP_CLEANUP_ANCHOR_CHANGED"
    );
  }

  const helper=`

function cancelNativeRecovery(): void {

  if (
    !(
        (
          window.location.protocol === "paisarule-app:" &&
          window.location.hostname === "app"
        ) ||
        (
          window.location.protocol === "https:" &&
          window.location.hostname === "localhost" &&
          window.location.origin === "https://localhost"
        )
      ) ||
      window.location.port !== "" ||
      window.top !== window ||
      !window.isSecureContext ||
      !["/index.html","/"].includes(
        window.location.pathname
      )
  ) {
    return;
  }

  const lifecycle = (
    window as unknown as {
      paisaruleNativeRecoveryLifecycle?: {
        cancelRecovery: () => Promise<{
          code:number;
          data:{success:boolean;status:string};
        }>;
      };
    }
  ).paisaruleNativeRecoveryLifecycle;

  if (!lifecycle) {
    return;
  }

  try {

    void lifecycle.cancelRecovery().catch(
      () => undefined
    );

  } catch {
    // Cancellation is local and best effort.
    // Existing navigation and expiry guards remain.
  }
}

`;

  const result=helper+
    transformed.replace(
      cleanupAnchor,
      cleanupReplacement
    );

  parse(result,RECOVERY);

  return polishRecovery(result);
}

export function transformRegistration(source) {

  const ast=parse(source,REGISTRATION);

  const fn=one(

    findNodes(ast,node=>

      ts.isFunctionDeclaration(node) &&

      node.name?.text==="post" &&

      node.body &&

      node.parameters.length===4
    ),

    "REGISTRATION_POST"
  );

  const original=fn.body.getText(ast);

  if (

    !original.includes(
      "validateBase(base)"
    ) ||

    !original.includes("await fetch(") ||

    !original.includes(
      "/registration/automatic/submit"
    )

  ) {

    throw Error(
      "REGISTRATION_NETWORK_CONTRACT_CHANGED"
    );
  }

  const body=`{
    if (
      window.location.protocol !== "paisarule-app:" ||
      window.location.hostname !== "app" ||
      window.location.pathname !==
        "/business-registration/"
    ) {
      throw new Error("REGISTRATION_ROUTE_DENIED");
    }

    void base;

    type NativeResult = {
      code:number;
      data:ApiResult;
    };

    const bridge = (
      window as unknown as {
        paisaruleNativeAccount?: {
          createRegistrationIntent:
            (input:Record<string,unknown>) =>
              Promise<NativeResult>;
          sendRegistrationOtp:
            (input:Record<string,unknown>,reference:string) =>
              Promise<NativeResult>;
          verifyRegistrationOtp:
            (input:Record<string,unknown>,reference:string) =>
              Promise<NativeResult>;
        };
      }
    ).paisaruleNativeAccount;

    if (!bridge) {
      throw new Error(
        "REGISTRATION_API_UNAVAILABLE"
      );
    }

    switch(path) {

      case "/registration/intents":
        return bridge.createRegistrationIntent(body);

      case "/registration/otp/send":
        if (!bearer || !TOKEN.test(bearer)) {
          throw new Error(
            "REGISTRATION_AUTH_REQUIRED"
          );
        }
        return bridge.sendRegistrationOtp(body,bearer);

      case "/registration/otp/verify":
        if (!bearer || !TOKEN.test(bearer)) {
          throw new Error(
            "REGISTRATION_AUTH_REQUIRED"
          );
        }
        return bridge.verifyRegistrationOtp(body,bearer);

      case "/registration/automatic/submit":
      case "/registration/applications/submit":
        throw new Error(
          "REGISTRATION_RELEASE_PENDING"
        );

      default:
        throw new Error(
          "REGISTRATION_ROUTE_DENIED"
        );
    }
  }`;

  return replaceBody(

    source,

    fn.body,

    body,

    REGISTRATION
  );
}

export function transformUsername(source) {

  const file="usePaisaruleUsernameAvailability.ts";

  const ast=parse(source,file);

  const statement=one(

    findNodes(ast,node=>

      ts.isVariableStatement(node) &&

      node.declarationList.declarations.some(
        declaration=>

          declaration.name.getText(ast)==="response" &&

          declaration.initializer?.getText(ast)
            .startsWith("await fetch(")
      )
    ),

    "USERNAME_FETCH"
  );

  if (

    !statement.getText(ast).includes(
      "encodeURIComponent(username)"
    )

  ) {

    throw Error(
      "USERNAME_NETWORK_CONTRACT_CHANGED"
    );
  }

  const replacement=`if (
          window.location.protocol !== "paisarule-app:" ||
          window.location.hostname !== "app" ||
          window.location.pathname !==
            "/business-registration/"
        ) {
          throw new Error(
            "USERNAME_API_UNAVAILABLE"
          );
        }

        const bridge = (
          window as unknown as {
            paisaruleNativeAccount?: {
              checkUsername:
                (value:string) => Promise<{
                  code:number;
                  data:Record<string,unknown>;
                }>;
            };
          }
        ).paisaruleNativeAccount;

        if (!bridge) {
          throw new Error(
            "USERNAME_API_UNAVAILABLE"
          );
        }

        const result =
          await bridge.checkUsername(username);

        if (
          !result ||
          !Number.isInteger(result.code) ||
          result.code < 200 ||
          result.code > 599 ||
          !result.data ||
          typeof result.data !== "object"
        ) {
          throw new Error(
            "INVALID_USERNAME_RESPONSE"
          );
        }

        const response = new Response(
          JSON.stringify(result.data),
          {
            status:result.code,
            headers:{
              "Content-Type":"application/json"
            }
          }
        );`;

  return replaceBody(

    source,

    statement,

    replacement,

    file
  );
}

export function nativeAccountTransform() {

  return {

    name:"paisarule-native-account-r167",

    enforce:"pre",

    transform(code,id) {

      const file=id.split("?")[0]
        .replace(/\\/g,"/");

      if (

        !file.includes(
          "/app/renderer/v2/"
        )

      ) {

        return null;
      }

      if (file.endsWith("/"+RECOVERY)) {

        return {

          code:transformRecovery(code),

          map:null
        };
      }

      if (file.endsWith("/"+REGISTRATION)) {

        return {

          code:transformRegistration(code),

          map:null
        };
      }

      if (

        file.endsWith(".ts") &&

        code.includes(
          "export function usePaisaruleUsernameAvailability"
        )

      ) {

        return {

          code:transformUsername(code),

          map:null
        };
      }

      return null;
    }
  };
}