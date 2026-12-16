"use strict";

const fs=require("node:fs");

const {Client}=require("pg");

const assert=require("node:assert/strict");

const DB=
    "paisarule_remote_logout_staging_r92_c0d1c679b3ef";

async function main(){

    const input=JSON.parse(
        fs.readFileSync(0,"utf8")
    );

    const client=new Client({

        host:"127.0.0.1",

        port:55442,

        database:DB,

        user:"postgres",

        password:input.password,

        ssl:false,

        connectionTimeoutMillis:5000,

        statement_timeout:5000
    });

    input.password="";

    client.on("error",()=>{});

    try{

        await client.connect();

        await client.query("BEGIN READ ONLY");

        const identity=await client.query(`

            SELECT

                current_database() AS db,

                host(inet_server_addr()) AS host,

                inet_server_port() AS port,

                current_setting(
                    'server_version_num'
                ) AS version

        `);

        const row=identity.rows[0];

        assert.equal(row.db,DB);

        assert.equal(row.host,"127.0.0.1");

        assert.equal(Number(row.port),55442);

        assert.equal(

            Math.floor(Number(row.version)/10000),

            18
        );

        const tables=await client.query(`

            SELECT tablename

            FROM pg_catalog.pg_tables

            WHERE schemaname='public'

            ORDER BY tablename

        `);

        let residue=0;

        for(const item of tables.rows){

            const name=item.tablename;

            if(!/^paisarule_[a-z0-9_]+$/.test(name)){

                continue;
            }

            // Nonce and rate records can remain
            // after earlier isolated security tests.
            // Never delete any records here.

            const result=await client.query(

                'SELECT count(*)::int AS total FROM public."'+

                name+'"'
            );

            const total=result.rows[0].total;

            if(total>0){

                console.log(

                    "NONEMPTY_TABLE="+name+

                    " COUNT="+total
                );

                if(!/nonce|rate.limit/.test(name)){

                    residue+=total;
                }
            }
        }

        await client.query("ROLLBACK");

        console.log(

            "NON_SECURITY_RECORD_RESIDUE="+residue
        );

        if(residue!==0){

            console.log(

                "STAGING_RESIDUE_CHECK=FAIL"
            );

            process.exitCode=2;

        }else{

            console.log(

                "STAGING_RESIDUE_CHECK=PASS"
            );
        }

    }finally{

        await client.end().catch(()=>{});
    }
}

main().catch(error=>{

    console.log(

        "STAGING_AUDIT_ERROR="+

        (error.code || "AUDIT_FAILED")
    );

    process.exitCode=1;
});