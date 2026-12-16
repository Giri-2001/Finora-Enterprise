"use strict";

function createEventReconnectSupervisor({

    listener,

    hub,

    checkIntervalMs=1000,

    minimumRetryMs=1000,

    maximumRetryMs=30000

}={}){

    if(

        typeof listener?.start!=="function" ||

        typeof listener?.stop!=="function" ||

        typeof hub?.status!=="function" ||

        typeof hub?.invalidate!=="function" ||

        !Number.isInteger(checkIntervalMs) ||

        !Number.isInteger(minimumRetryMs) ||

        !Number.isInteger(maximumRetryMs) ||

        checkIntervalMs<50 ||

        minimumRetryMs<50 ||

        maximumRetryMs<minimumRetryMs

    ){

        throw Error(
            "INVALID_RECONNECT_CONFIGURATION"
        );
    }

    let running=false;

    let timer=null;

    let pending=null;

    let stopping=null;

    let generation=0;

    let failures=0;

    function clearTimer(){

        if(timer!==null){

            clearTimeout(timer);

            timer=null;
        }
    }

    function schedule(delay,epoch){

        if(

            !running ||

            epoch!==generation

        ){

            return;
        }

        clearTimer();

        timer=setTimeout(()=>{

            timer=null;

            void tick(epoch);

        },delay);

        timer.unref?.();
    }

    function tick(epoch){

        if(

            !running ||

            epoch!==generation

        ){

            return Promise.resolve(false);
        }

        if(pending){

            return pending;
        }

        const work=async()=>{

            let ready=false;

            try{

                if(hub.status().ready===true){

                    ready=true;

                }else{

                    ready=

                        await listener.start()

                            ===true &&

                        hub.status().ready===true;
                }

            }catch{

                ready=false;

                hub.invalidate();
            }

            if(

                !running ||

                epoch!==generation

            ){

                return false;
            }

            if(ready){

                failures=0;

                schedule(
                    checkIntervalMs,
                    epoch
                );

            }else{

                failures=Math.min(
                    failures+1,
                    30
                );

                const delay=Math.min(

                    maximumRetryMs,

                    minimumRetryMs *

                    Math.pow(
                        2,
                        failures-1
                    )
                );

                schedule(delay,epoch);
            }

            return ready;
        };

        pending=work().finally(()=>{

            pending=null;
        });

        return pending;
    }

    function start(){

        if(stopping){

            return Promise.resolve(false);
        }

        if(running){

            return pending ||

                Promise.resolve(
                    hub.status().ready===true
                );
        }

        running=true;

        failures=0;

        const epoch=++generation;

        return tick(epoch);
    }

    function stop(){

        if(stopping){

            return stopping;
        }

        running=false;

        generation++;

        clearTimer();

        hub.invalidate();

        const previous=pending;

        stopping=(async()=>{

            try{

                await listener.stop();

                if(previous){

                    await previous;
                }

            }finally{

                hub.invalidate();
            }

        })().finally(()=>{

            stopping=null;
        });

        return stopping;
    }

    function status(){

        return Object.freeze({

            running,

            ready:
                running &&
                hub.status().ready===true,

            failures
        });
    }

    return Object.freeze({

        start,

        stop,

        status
    });
}

module.exports=Object.freeze({

    createEventReconnectSupervisor
});