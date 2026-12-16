
"use strict";

const {
    createCustomerProductionAuthority
}=require(
    "./paisaruleCustomerProductionAuthority.D521.js"
);

const route="/owner/settings/gold-custody/release";

function createGoldProductionAuthority({

    env=process.env,

    now=Date.now

}={}){

    const existingCustomerAuthority=
        createCustomerProductionAuthority({

            env,

            now,

            kind:"CUSTOMER"
        });

    return async function authorize(scope,req){

        if(

            req?.method!=="PUT" ||

            req.url!==route ||

            env.PAISARULE_GOLD_CUSTODY_RELEASE_APPROVED
                !=="1" ||

            env.PAISARULE_GOLD_STORAGE_RELEASE_APPROVED
                !=="1" ||

            env.PAISARULE_SETTINGS_RELEASE_APPROVED
                !=="1"

        ){

            return false;
        }

        // Internal policy evaluation only.
        // Does not call Customer Save.
        // No Customer mutation or billing occurs.

        return await existingCustomerAuthority(

            scope,

            Object.freeze({

                method:"POST",

                url:"/owner/storage/customers/save"
            })

        )===true;
    };
}

module.exports=Object.freeze({

    createGoldProductionAuthority
});
