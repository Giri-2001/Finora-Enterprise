"use strict";

const {Client}=require("pg");

function createDedicatedRemoteListener({

    connectionString,

    ssl,

    ClientClass=Client

}={}){

    if(

        typeof connectionString!=="string" ||

        connectionString.length<20 ||

        typeof ClientClass!=="function"

    ){

        throw Error(
            "REMOTE_LISTENER_CONFIGURATION_REQUIRED"
        );
    }

    let parsed;

    try{

        parsed=new URL(connectionString);

    }catch{

        throw Error(
            "INVALID_REMOTE_LISTENER_CONFIGURATION"
        );
    }

    if(

        !["postgres:","postgresql:"]
            .includes(parsed.protocol) ||

        !parsed.hostname ||

        !parsed.pathname ||

        parsed.pathname==="/"

    ){

        throw Error(
            "INVALID_REMOTE_LISTENER_CONFIGURATION"
        );
    }

    // Do not log or export the connection string.
    // Keep the same PostgreSQL TLS configuration
    // as the existing server pool.

    return async function connectRemoteListener(){

        const options={

            connectionString,

            connectionTimeoutMillis:5000,

            statement_timeout:10000,

            keepAlive:true,

            keepAliveInitialDelayMillis:10000,

            application_name:
                "paisarule_remote_logout_listener"
        };

        if(ssl!==undefined){

            options.ssl=ssl;
        }

        const client=new ClientClass(options);

        // Prevent an unhandled error before
        // the event supervisor installs its handlers.

        client.on("error",()=>{});

        try{

            await client.connect();

            return client;

        }catch{

            try{

                await client.end();

            }catch{}

            throw Error(
                "REMOTE_LISTENER_CONNECTION_UNAVAILABLE"
            );
        }
    };
}

module.exports=Object.freeze({

    createDedicatedRemoteListener
});