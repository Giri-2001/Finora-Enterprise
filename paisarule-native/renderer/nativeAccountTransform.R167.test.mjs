import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

import {
  transformRecovery,
  transformRegistration,
  transformUsername,
  nativeAccountTransform
} from "./nativeAccountTransform.R167.mjs";

const auth=path.join(
  process.cwd(),
  "app/renderer/v2/pages/auth"
);

const recovery=fs.readFileSync(
  path.join(
    auth,
    "PaisaruleCloudPasswordRecovery.D521.tsx"
  ),
  "utf8"
);

const registration=fs.readFileSync(
  path.join(
    auth,
    "paisaruleRegistrationLocalClient.ts"
  ),
  "utf8"
);

const username=fs.readFileSync(
  process.env.PAISARULE_R167_USERNAME_FILE,
  "utf8"
);

function syntaxCheck(source,fileName) {

  const result=ts.transpileModule(source,{

    fileName,

    compilerOptions:{

      target:ts.ScriptTarget.ES2022,

      module:ts.ModuleKind.ESNext,

      jsx:ts.JsxEmit.ReactJSX,

      isolatedModules:true
    },

    reportDiagnostics:true
  });

  const errors=(result.diagnostics||[])
    .filter(item=>

      item.category===
        ts.DiagnosticCategory.Error
    );

  assert.deepEqual(

    errors.map(item=>ts.flattenDiagnosticMessageText(
      item.messageText,"\n"
    )),

    []
  );

  assert.ok(result.outputText.length>0);
}

test("Recovery actual source transformation",()=>{

  const result=transformRecovery(recovery);

  for (const method of [

    "requestRecovery",

    "verifyRecovery",

    "resetPassword"

  ]) {

    assert.ok(

      result.includes(
        "bridge."+method+"(payload)"
      )
    );
  }

  assert.equal(

    result.includes(
      "RECOVERY_BASE + operation"
    ),

    false
  );
});

test("Recovery transformed TSX compiles",()=>{

  syntaxCheck(

    transformRecovery(recovery),

    "PaisaruleCloudPasswordRecovery.D521.tsx"
  );
});

test("Recovery timeout and cancellation preserved",()=>{

  const result=transformRecovery(recovery);

  assert.ok(
    result.includes(
      "pending.current = controller"
    )
  );

  assert.ok(
    result.includes(
      "controller.signal.aborted"
    )
  );

  assert.ok(
    result.includes(
      "window.clearTimeout(timer)"
    )
  );
});

test("Recovery actual request guard retained",()=>{

  const result=transformRecovery(recovery);

  assert.ok(result.includes("!enabled"));

  assert.ok(
    result.includes(
      "PAYLOAD_TOO_LARGE"
    )
  );

  assert.equal(

    result.includes("await fetch("),

    false
  );
});

test("Registration native methods connected",()=>{

  const result=transformRegistration(
    registration
  );

  for (const marker of [

    "bridge.createRegistrationIntent(body)",

    "bridge.sendRegistrationOtp(body,bearer)",

    "bridge.verifyRegistrationOtp(body,bearer)"

  ]) {

    assert.ok(result.includes(marker));
  }
});

test("Registration transformed TS compiles",()=>{

  syntaxCheck(

    transformRegistration(registration),

    "paisaruleRegistrationLocalClient.ts"
  );
});

test("Registration final submission remains locked",()=>{

  const result=transformRegistration(
    registration
  );

  assert.ok(

    result.includes(
      "REGISTRATION_RELEASE_PENDING"
    )
  );

  assert.equal(

    result.includes("await fetch("),

    false
  );
});

test("Username native availability connected",()=>{

  const result=transformUsername(username);

  assert.ok(

    result.includes(
      "await bridge.checkUsername(username)"
    )
  );

  assert.equal(

    result.includes("await fetch("),

    false
  );
});

test("Username transformed TS compiles",()=>{

  syntaxCheck(

    transformUsername(username),

    "usePaisaruleUsernameAvailability.ts"
  );
});

test("Original username server validation preserved",()=>{

  const result=transformUsername(username);

  for (const marker of [

    "payload?.success !== true",

    "payload?.verified !== true",

    "payload?.username !== username",

    'typeof payload?.available !== "boolean"'

  ]) {

    assert.ok(result.includes(marker));
  }
});

test("Unrelated source remains unchanged",()=>{

  assert.equal(

    nativeAccountTransform().transform(

      "export const value=1;",

      "/app/renderer/v2/Unrelated.ts"
    ),

    null
  );
});

test("Outside target directory unchanged",()=>{

  assert.equal(

    nativeAccountTransform().transform(

      recovery,

      "/other/PaisaruleCloudPasswordRecovery.D521.tsx"
    ),

    null
  );
});

test("Unexpected recovery source rejected",()=>{

  assert.throws(()=>transformRecovery(""));
});

test("Unexpected registration source rejected",()=>{

  assert.throws(()=>transformRegistration(""));
});

test("Unexpected username source rejected",()=>{

  assert.throws(()=>transformUsername(""));
});