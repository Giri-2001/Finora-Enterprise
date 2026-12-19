"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");

const {
  createNativeSettingsHttps
}=require("./nativeSettingsHttps.R199.cjs");

const bearer="a".repeat(64);

function fixture(options={}) {

  const calls=[];

  const transport=createNativeSettingsHttps({

    enabled:true,

    fetchImpl:async(url,init)=>{

      calls.push({url,init});

      const name=url.split("/").at(-1);

      const section={
        business:"BUSINESS",
        branch:"BRANCH",
        profile:"OWNER",
        numbering:"NUMBERING"
      }[name];

      return new Response(
        JSON.stringify({
          success:true,
          section,
          data:{}
        }),
        {
          status:200,
          headers:{"Content-Type":"application/json"}
        }
      );
    },

    ...options
  });

  return {transport,calls};
}

test("disabled transport never requests upstream",async()=>{

  const {transport,calls}=fixture({enabled:false});

  const result=await transport.execute(
    "BUSINESS","GET",bearer
  );

  assert.equal(result.httpStatus,503);
  assert.equal(calls.length,0);
});

test("four read operations use exact native routes",async()=>{

  const {transport,calls}=fixture();

  const paths={
    BUSINESS:"business",
    BRANCH:"branch",
    OWNER:"profile",
    NUMBERING:"numbering"
  };

  for(const [section,path] of Object.entries(paths)) {

    const result=await transport.execute(
      section,"GET",bearer
    );

    assert.equal(result.httpStatus,200);

    const call=calls.at(-1);

    assert.equal(
      call.url,
      "https://native-api.paisarule.com/native/v1/owner/settings/"+path
    );

    assert.equal(call.init.method,"GET");
    assert.equal(call.init.credentials,"omit");
    assert.equal(call.init.redirect,"manual");
    assert.equal(
      call.init.headers.Authorization,
      "Bearer "+bearer
    );

    assert.equal(
      Object.hasOwn(call.init,"body"),
      false
    );
  }

  assert.equal(calls.length,4);
});

test("arbitrary routes and methods denied",async()=>{

  const {transport,calls}=fixture();

  for(const [section,method] of [
    ["GOLD_STORAGE","PUT"],
    ["BUSINESS","POST"],
    ["https://example.invalid","GET"],
    ["__proto__","GET"]
  ]) {

    const result=await transport.execute(
      section,method,bearer
    );

    assert.equal(result.httpStatus,400);
  }

  assert.equal(calls.length,0);
});

test("missing and invalid bearer denied",async()=>{

  const {transport,calls}=fixture();

  for(const value of [undefined,"","invalid"]) {

    const result=await transport.execute(
      "BUSINESS","GET",value
    );

    assert.equal(result.httpStatus,401);
  }

  assert.equal(calls.length,0);
});

test("GET body denied",async()=>{

  const {transport,calls}=fixture();

  const result=await transport.execute(
    "BUSINESS","GET",bearer,{}
  );

  assert.equal(result.httpStatus,400);
  assert.equal(calls.length,0);
});

test("business save preserves existing field contract",async()=>{

  const {transport,calls}=fixture();

  const input={
    address:" Synthetic address ",
    phone:"",
    email:"",
    gst:"",
    revision:0
  };

  const result=await transport.execute(
    "BUSINESS","PUT",bearer,input
  );

  assert.equal(result.httpStatus,200);

  assert.deepEqual(
    JSON.parse(calls[0].init.body),
    {...input,address:"Synthetic address"}
  );
});

test("renderer-supplied owner scope denied",async()=>{

  const {transport,calls}=fixture();

  const result=await transport.execute(
    "BRANCH","PUT",bearer,
    {
      officePhotos:[],
      revision:0,
      ownerId:"invalid"
    }
  );

  assert.equal(result.httpStatus,400);
  assert.equal(calls.length,0);
});

test("branch and owner photo counts preserved",async()=>{

  const {transport,calls}=fixture();

  const photo="data:image/png;base64,AAAA";

  const branch=await transport.execute(
    "BRANCH","PUT",bearer,
    {officePhotos:[photo,photo,photo],revision:0}
  );

  const owner=await transport.execute(
    "OWNER","PUT",bearer,
    {ownerPhotos:[photo,photo],revision:0}
  );

  assert.equal(branch.httpStatus,200);
  assert.equal(owner.httpStatus,200);

  const invalid=await transport.execute(
    "OWNER","PUT",bearer,
    {ownerPhotos:[photo,photo,photo],revision:0}
  );

  assert.equal(invalid.httpStatus,400);
  assert.equal(calls.length,2);
});

test("large photo payload passes native transport",async()=>{

  const {transport,calls}=fixture();

  const photo=
    "data:image/png;base64,"+
    "A".repeat(1024*1024);

  const result=await transport.execute(
    "BRANCH","PUT",bearer,
    {officePhotos:[photo],revision:0}
  );

  assert.equal(result.httpStatus,200);

  assert.equal(
    JSON.parse(calls[0].init.body).officePhotos[0],
    photo
  );
});

test("oversized photo request denied",async()=>{

  const {transport,calls}=fixture();

  const photo=
    "data:image/png;base64,"+
    "A".repeat(22*1024*1024);

  const result=await transport.execute(
    "OWNER","PUT",bearer,
    {ownerPhotos:[photo],revision:0}
  );

  assert.equal(result.httpStatus,413);
  assert.equal(calls.length,0);
});

test("permanent numbering range preserved",async()=>{

  const {transport,calls}=fixture();

  for(const value of [1,991000]) {

    const result=await transport.execute(
      "NUMBERING","PUT",bearer,
      {startingCustomerNumber:value}
    );

    assert.equal(result.httpStatus,200);
  }

  for(const value of [0,991001,1.5]) {

    const result=await transport.execute(
      "NUMBERING","PUT",bearer,
      {startingCustomerNumber:value}
    );

    assert.equal(result.httpStatus,400);
  }

  assert.equal(calls.length,2);
});

test("redirects are not followed",async()=>{

  const {transport}=fixture({

    fetchImpl:async()=>new Response(null,{
      status:302,
      headers:{Location:"https://example.invalid"}
    })
  });

  const result=await transport.execute(
    "BUSINESS","GET",bearer
  );

  assert.equal(result.httpStatus,503);
});

test("server conflict error remains available",async()=>{

  const {transport}=fixture({

    fetchImpl:async()=>new Response(
      JSON.stringify({
        success:false,
        errorCode:"SETTINGS_REVISION_CONFLICT"
      }),
      {
        status:409,
        headers:{"Content-Type":"application/json"}
      }
    )
  });

  const result=await transport.execute(
    "BUSINESS","GET",bearer
  );

  assert.equal(result.httpStatus,409);
  assert.equal(
    result.body.errorCode,
    "SETTINGS_REVISION_CONFLICT"
  );
});

test("private response fields rejected",async()=>{

  const {transport}=fixture({

    fetchImpl:async()=>new Response(
      JSON.stringify({
        success:true,
        section:"BUSINESS",
        data:{sessionToken:"synthetic"}
      }),
      {
        status:200,
        headers:{"Content-Type":"application/json"}
      }
    )
  });

  const result=await transport.execute(
    "BUSINESS","GET",bearer
  );

  assert.equal(result.httpStatus,503);
  assert.equal(result.body.success,false);
});

test("wrong response section rejected",async()=>{

  const {transport}=fixture({

    fetchImpl:async()=>new Response(
      JSON.stringify({
        success:true,
        section:"OWNER",
        data:{}
      }),
      {
        status:200,
        headers:{"Content-Type":"application/json"}
      }
    )
  });

  const result=await transport.execute(
    "BUSINESS","GET",bearer
  );

  assert.equal(result.httpStatus,503);
});

test("oversized response rejected",async()=>{

  const {transport}=fixture({

    fetchImpl:async()=>new Response(
      JSON.stringify({
        success:true,
        section:"BUSINESS",
        data:{address:"x".repeat(40000)}
      }),
      {
        status:200,
        headers:{"Content-Type":"application/json"}
      }
    )
  });

  const result=await transport.execute(
    "BUSINESS","GET",bearer
  );

  assert.equal(result.httpStatus,503);
});