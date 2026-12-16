function dateOnly(value){

    if(typeof value!=="string"){

        throw Error("INVALID_CLOUD_DATE");
    }

    const match =
        /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/
            .exec(value);

    if(!match){

        throw Error("UNSUPPORTED_CLOUD_DATE_FORMAT");
    }

    const date = match[1];

    if(!Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString()
            .slice(0,10)!==date){

        throw Error("INVALID_CALENDAR_DATE");
    }

    return date;
}


module.exports={dateOnly};
