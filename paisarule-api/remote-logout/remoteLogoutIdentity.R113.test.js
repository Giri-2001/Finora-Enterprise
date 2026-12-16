"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const fs=require("node:fs");

const path=require("node:path");

const vm=require("node:vm");

const {

    createRequire

}=require("node:module");

const filename=path.join(

    __dirname,

    "remoteLogoutIdentity.R113.js"
);

const source=fs.readFileSync(

    filename,

    "utf8"
);

const moduleObject={exports:{}};

const context={

    module:moduleObject,

    exports:moduleObject.exports,

    require:createRequire(filename),

    Buffer,

    URL,

    console
};

vm.runInNewContext(

    source+

    "\nmodule.exports={maskEmail};",

    context,

    {filename}
);

const {maskEmail}=moduleObject.exports;

const cases=[

    [

        "durgaowner171@gmail.com",

        "durxxx171@gmail.com"
    ],

    [

        "rameshkumar123@gmail.com",

        "ramxxx123@gmail.com"
    ],

    [

        "sureshfinance456@gmail.com",

        "surxxx456@gmail.com"
    ],

    [

        "finance.owner789@gmail.com",

        "finxxx789@gmail.com"
    ],

    [

        "abcdefg@gmail.com",

        "abcxxxefg@gmail.com"
    ],

    [

        "abcdef@gmail.com",

        "axxxf@gmail.com"
    ],

    [

        "abc@gmail.com",

        "axxxc@gmail.com"
    ],

    [

        "ab@gmail.com",

        "xxx@gmail.com"
    ],

    [

        "a@gmail.com",

        "xxx@gmail.com"
    ]

];

for(const [input,expected] of cases){

    test(

        "Registered Gmail masking: "+expected,

        ()=>{

            assert.equal(

                maskEmail(input),

                expected
            );

            assert.notEqual(

                maskEmail(input),

                input
            );
        }
    );
}

test("Invalid email never reveals input",()=>{

    for(const input of [

        null,

        undefined,

        "",

        "private@example.com",

        "invalid",

        "a\nb@gmail.com",

        "<script>@gmail.com"

    ]){

        assert.equal(

            maskEmail(input),

            "xxx@gmail.com"
        );
    }
});

test("Original registered Gmail remains unchanged",()=>{

    const email="finance.owner789@gmail.com";

    const masked=maskEmail(email);

    assert.equal(

        masked,

        "finxxx789@gmail.com"
    );

    assert.equal(

        email,

        "finance.owner789@gmail.com"
    );
});

test("Identity service public factory preserved",()=>{

    const original=require(

        "./remoteLogoutIdentity.R83.js"
    );

    const updated=require(

        "./remoteLogoutIdentity.R113.js"
    );

    assert.deepEqual(

        Object.keys(updated).sort(),

        Object.keys(original).sort()
    );

    assert.equal(

        typeof updated.createRemoteLogoutIdentity,

        "function"
    );
});