const MAX_METADATA=4*1024*1024;

const MAX_PART=5*1024*1024;

const encoder=new TextEncoder();

const decoder=new TextDecoder("utf-8",{
    fatal:true
});

export function encodeMediaEnvelope(

    metadata,

    binary=new Uint8Array(0)

) {

    if(!(binary instanceof Uint8Array)) {

        throw Error("INVALID_MEDIA_BINARY");
    }

    if(binary.byteLength>MAX_PART) {

        throw Error("MEDIA_PART_LIMIT_EXCEEDED");
    }

    const json=encoder.encode(
        JSON.stringify(metadata)
    );

    if(

        json.byteLength<2 ||

        json.byteLength>MAX_METADATA

    ) {

        throw Error("MEDIA_METADATA_LIMIT_EXCEEDED");
    }

    const result=new Uint8Array(

        4+json.byteLength+binary.byteLength
    );

    new DataView(result.buffer)
        .setUint32(0,json.byteLength,false);

    result.set(json,4);

    result.set(binary,4+json.byteLength);

    return result;
}

export function decodeMediaEnvelope(input) {

    if(!(input instanceof Uint8Array)) {

        throw Error("INVALID_MEDIA_ENVELOPE");
    }

    if(

        input.byteLength<6 ||

        input.byteLength>4+MAX_METADATA+MAX_PART

    ) {

        throw Error("MEDIA_ENVELOPE_LIMIT_EXCEEDED");
    }

    const length=new DataView(

        input.buffer,

        input.byteOffset,

        input.byteLength

    ).getUint32(0,false);

    if(

        length<2 ||

        length>MAX_METADATA ||

        length+4>input.byteLength

    ) {

        throw Error("INVALID_MEDIA_METADATA_LENGTH");
    }

    const metadata=JSON.parse(

        decoder.decode(

            input.subarray(4,4+length)

        )
    );

    if(

        !metadata ||

        typeof metadata!=="object" ||

        Array.isArray(metadata)

    ) {

        throw Error("INVALID_MEDIA_METADATA");
    }

    const binary=input.subarray(4+length);

    if(binary.byteLength>MAX_PART) {

        throw Error("MEDIA_PART_LIMIT_EXCEEDED");
    }

    return {metadata,binary};
}