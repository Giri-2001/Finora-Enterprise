/*
 * Discard an unread upstream response without waiting
 * for a potentially stalled cancellation promise.
 * Active readers remain owned by readNotificationBounded.
 */

const discarded=new WeakSet();

export function discardNotificationResponse(response){
    try{
        const body=response?.body;

        if(!body || body.locked || discarded.has(body)){
            return;
        }

        discarded.add(body);

        Promise.resolve(body.cancel()).catch(()=>{});
    }catch{}
}

export function checkpointNotificationResponse(response,context){
    try{
        context.checkpoint();
    }catch(error){
        discardNotificationResponse(response);
        throw error;
    }
}