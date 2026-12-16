import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

import {
  transformRecovery
} from "./nativeAccountTransform.R167.mjs";

const source=fs.readFileSync(

  path.resolve(
    "app/renderer/v2/pages/auth/",
    "PaisaruleCloudPasswordRecovery.D521.tsx"
  ),

  "utf8"
).replace(/\r\n/g,"\n");

const transformed=transformRecovery(source);

const ast=ts.createSourceFile(

  "recovery.tsx",

  transformed,

  ts.ScriptTarget.Latest,

  true,

  ts.ScriptKind.TSX
);

const helper=ast.statements.find(node=>

  ts.isFunctionDeclaration(node) &&

  node.name?.text==="cancelNativeRecovery"
);

assert.ok(helper);

const compiled=ts.transpileModule(

  helper.getText(ast),

  {
    compilerOptions:{
      target:ts.ScriptTarget.ES2022
    }
  }
).outputText;

function fixture(options={}){

  let calls=0;

  const location={

    protocol:"paisarule-app:",

    hostname:"app",

    pathname:"/index.html",

    ...options.location
  };

  const window={

    location,

    paisaruleNativeRecoveryLifecycle:{

      cancelRecovery(){

        calls++;

        if(options.throwSync){

          throw Error("SYNTHETIC_ERROR");
        }

        if(options.rejectAsync){

          return Promise.reject(
            Error("SYNTHETIC_REJECTION")
          );
        }

        return Promise.resolve({

          code:200,

          data:{

            success:true,

            status:"RECOVERY_CANCELLED"
          }
        });
      }
    }
  };

  if(options.missingBridge){

    delete window.paisaruleNativeRecoveryLifecycle;
  }

  const context=vm.createContext({window});

  vm.runInContext(
    compiled,context
  );

  return {

    calls:()=>calls,

    cancel:()=>vm.runInContext(

      "cancelNativeRecovery()",

      context
    )
  };
}

test("Native popup unmount calls cancellation",()=>{

  assert.ok(

    transformed.includes(

      "pending.current?.abort();\n"+
      "      cancelNativeRecovery();"
    )
  );

  assert.equal(

    source.includes("cancelNativeRecovery"),

    false
  );
});

test("Native abort calls cancellation",()=>{

  assert.match(

    transformed,

    /const abort = \(\) => \{\s*cancelNativeRecovery\(\);/
  );
});

test("Native failure calls cancellation",()=>{

  assert.match(

    transformed,

    /catch \(error\) \{\s*cancelNativeRecovery\(\);\s*throw error;/
  );
});

test("Trusted local Login invokes cancellation",()=>{

  const f=fixture();

  f.cancel();

  assert.equal(f.calls(),1);
});

test("Website cannot invoke native cancellation",()=>{

  const f=fixture({

    location:{

      protocol:"https:",

      hostname:"paisarule.com"
    }
  });

  f.cancel();

  assert.equal(f.calls(),0);
});

test("Registration route cannot invoke recovery cancellation",()=>{

  const f=fixture({

    location:{

      pathname:"/business-registration/"
    }
  });

  f.cancel();

  assert.equal(f.calls(),0);
});

test("Unexpected native hostname denied",()=>{

  const f=fixture({

    location:{hostname:"untrusted"}
  });

  f.cancel();

  assert.equal(f.calls(),0);
});

test("Missing lifecycle bridge is handled safely",()=>{

  const f=fixture({missingBridge:true});

  assert.doesNotThrow(()=>f.cancel());

  assert.equal(f.calls(),0);
});

test("Synchronous cancellation failure is handled",()=>{

  const f=fixture({throwSync:true});

  assert.doesNotThrow(()=>f.cancel());

  assert.equal(f.calls(),1);
});

test("Asynchronous cancellation rejection is handled",async()=>{

  const f=fixture({rejectAsync:true});

  f.cancel();

  await new Promise(
    resolve=>setImmediate(resolve)
  );

  assert.equal(f.calls(),1);
});

test("Transformed Recovery TSX parses successfully",()=>{

  assert.equal(ast.parseDiagnostics.length,0);

  const result=ts.transpileModule(

    transformed,

    {

      fileName:"recovery.tsx",

      reportDiagnostics:true,

      compilerOptions:{

        target:ts.ScriptTarget.ES2022,

        jsx:ts.JsxEmit.ReactJSX
      }
    }
  );

  assert.equal(

    result.diagnostics.filter(
      d=>d.category===ts.DiagnosticCategory.Error
    ).length,

    0
  );
});