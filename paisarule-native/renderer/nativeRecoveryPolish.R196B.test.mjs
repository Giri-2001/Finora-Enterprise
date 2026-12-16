import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

import {
  transformRecovery
} from "./nativeAccountTransform.R167.mjs";

const original=fs.readFileSync(

  new URL(
    "../../app/renderer/v2/pages/auth/PaisaruleCloudPasswordRecovery.D521.tsx",
    import.meta.url
  ),

  "utf8"
);

const source=transformRecovery(
  original.replace(/\r\n/g,"\n")
);

const ast=ts.createSourceFile(
  "Recovery.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
);

test("Transformed Recovery TSX parses",()=>{

  assert.equal(ast.parseDiagnostics.length,0);
});

test("Transformed Recovery TSX transpiles",()=>{

  const result=ts.transpileModule(source,{

    compilerOptions:{

      target:ts.ScriptTarget.ES2022,

      module:ts.ModuleKind.ESNext,

      jsx:ts.JsxEmit.ReactJSX
    },

    reportDiagnostics:true
  });

  assert.equal(

    result.diagnostics.filter(
      x=>x.category===ts.DiagnosticCategory.Error
    ).length,

    0
  );
});

for(const marker of [

  '"Sending..."',

  '"Verifying..."',

  '"Please wait..."',

  "pr-cloud-login-spinner",

  "aria-busy={busy && !resending}",

  "font-size:13px",

  "font-weight:500",

  "font-weight:600",

  "margin-bottom:14px",

  "Password Reset Successful!",

  "Back to Sign In",

  "Verification Unsuccessful",

  "Please Check Your Details",

  "noValidate",

  "pr-r196b-resend-spinner",

  "if (feedback) return;",

  "if (inFlight.current || completed.current) return;",

  'result.status !== "RESET"',

  'result.status !== "VERIFIED"',

  "cancelNativeRecovery()",

  "completed.current = true;",

  "bridge.requestRecovery(payload)",

  "bridge.verifyRecovery(payload)",

  "bridge.resetPassword(payload)"

]){

  test("Required contract: "+marker,()=>{

    assert.ok(source.includes(marker));
  });
}

test("No native alert or confirm added",()=>{

  assert.doesNotMatch(
    source,
    /\b(?:window\.)?(?:alert|confirm)\s*\(/
  );
});

test("No explicit account-existence disclosure",()=>{

  assert.doesNotMatch(
    source,
    /email not registered|account not found|email not matched/i
  );
});

test("Original Website source remains unchanged",()=>{

  assert.ok(original.includes('await fetch('));

  assert.ok(!original.includes("pr-r196b-feedback"));
});