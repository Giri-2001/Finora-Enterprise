export const NOTIFICATION_DEADLINE_MS=15000;

function deadlineError(){
    return Error("NOTIFICATION_DEADLINE_EXCEEDED");
}

export async function withNotificationDeadline(
    operation,
    {timeoutMs=NOTIFICATION_DEADLINE_MS}={}
){
    if(typeof operation!=="function"){
        throw TypeError("INVALID_DEADLINE_OPERATION");
    }

    if(
        !Number.isSafeInteger(timeoutMs) ||
        timeoutMs<1 ||
        timeoutMs>NOTIFICATION_DEADLINE_MS
    ){
        throw TypeError("INVALID_DEADLINE_DURATION");
    }

    const controller=new AbortController();
    const signal=controller.signal;

    const expiresAt=performance.now()+timeoutMs;

    let timer;
    let closed=false;

    function checkpoint(){
        if(
            closed ||
            signal.aborted ||
            performance.now()>=expiresAt
        ){
            if(!signal.aborted){
                controller.abort(deadlineError());
            }

            throw deadlineError();
        }
    }

    const deadline=new Promise((_,reject)=>{
        timer=setTimeout(()=>{
            controller.abort(deadlineError());
            reject(deadlineError());
        },timeoutMs);
    });

    const context=Object.freeze({
        signal,
        checkpoint
    });

    try{
        const work=Promise.resolve().then(async()=>{
            checkpoint();

            const result=await operation(context);

            checkpoint();

            return result;
        });

        return await Promise.race([
            deadline,
            work
        ]);
    }finally{
        closed=true;
        clearTimeout(timer);

        if(!signal.aborted){
            controller.abort(deadlineError());
        }
    }
}

export async function readNotificationBounded(
    stream,
    limit,
    context
){
    if(
        !Number.isSafeInteger(limit) ||
        limit<1
    ){
        throw TypeError("INVALID_STREAM_LIMIT");
    }

    if(
        !context ||
        typeof context.checkpoint!=="function" ||
        !context.signal
    ){
        throw TypeError("DEADLINE_CONTEXT_REQUIRED");
    }

    context.checkpoint();

    if(!stream){
        return new Uint8Array(0);
    }

    const reader=stream.getReader();
    const signal=context.signal;

    let total=0;
    let complete=false;
    let rejectAbort;

    const chunks=[];

    const aborted=new Promise((_,reject)=>{
        rejectAbort=reject;
    });

    // Avoid an unhandled rejection before the first read.
    aborted.catch(()=>{});

    function cancel(){
        try{
            Promise.resolve(
                reader.cancel()
            ).catch(()=>{});
        }catch{}
    }

    function onAbort(){
        rejectAbort(deadlineError());
        cancel();
    }

    signal.addEventListener(
        "abort",
        onAbort,
        {once:true}
    );

    try{
        if(signal.aborted){
            onAbort();
        }

        while(true){
            context.checkpoint();

            const result=await Promise.race([
                reader.read(),
                aborted
            ]);

            context.checkpoint();

            if(result.done){
                complete=true;
                break;
            }

            const value=result.value;

            if(!(value instanceof Uint8Array)){
                throw TypeError("INVALID_STREAM_CHUNK");
            }

            if(value.byteLength>limit-total){
                throw Error("BODY_LIMIT_EXCEEDED");
            }

            total+=value.byteLength;

            chunks.push(
                new Uint8Array(value)
            );
        }

        const output=new Uint8Array(total);

        let offset=0;

        for(const chunk of chunks){
            output.set(chunk,offset);
            offset+=chunk.byteLength;
        }

        context.checkpoint();

        return output;
    }finally{
        signal.removeEventListener(
            "abort",
            onAbort
        );

        if(!complete){
            cancel();
        }

        try{
            reader.releaseLock();
        }catch{}
    }
}