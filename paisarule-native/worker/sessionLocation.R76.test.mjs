import test from "node:test";
import assert from "node:assert/strict";

import {
    readEdgeLocation
} from "./sessionLocation.R76.mjs";

function fixture(cf) {

    return {
        cf: {
            colo: "MAA",
            ...cf
        }
    };
}

function read(cf) {

    return readEdgeLocation(
        fixture(cf),
        {trustedIngress: true}
    );
}

test("Cloudflare approximate location", () => {

    assert.deepEqual(

        read({
            city: "Tirupati",
            region: "Andhra Pradesh",
            country: "IN"
        }),

        {
            city: "Tirupati",
            region: "Andhra Pradesh",
            countryCode: "IN",
            source: "CLOUDFLARE_IP_APPROXIMATE"
        }
    );
});

test("Missing trusted ingress denies location", () => {

    const result = readEdgeLocation(
        fixture({
            city: "Tirupati"
        })
    );

    assert.equal(result.source, null);
});

test("Invalid edge ingress denied", () => {

    assert.equal(

        read({
            colo: "invalid",
            city: "Tirupati"
        }).source,

        null
    );
});

test("Missing location remains unavailable", () => {

    assert.equal(
        read({}).source,
        null
    );
});

test("Country only remains supported", () => {

    const result = read({
        country: "IN"
    });

    assert.equal(result.countryCode, "IN");
    assert.equal(result.city, null);
});

test("Caller supplied location headers ignored", () => {

    const result = readEdgeLocation({

        cf: {
            colo: "MAA"
        },

        headers: new Headers({
            "X-Location-City": "Fake City"
        })

    }, {
        trustedIngress: true
    });

    assert.equal(result.city, null);
    assert.equal(result.source, null);
});

test("Invalid text rejected", () => {

    const result = read({

        city: "<script>",
        region: "State\nInjected",
        country: "INVALID"

    });

    assert.equal(result.source, null);
});

test("Oversized location rejected", () => {

    assert.equal(

        read({
            city: "x".repeat(129)
        }).source,

        null
    );
});

test("Unknown country is not guessed", () => {

    assert.equal(
        read({country: "XX"}).source,
        null
    );
});

test("Private location fields are never exported", () => {

    const result = read({

        city: "Tirupati",
        country: "IN",
        latitude: "13.6",
        longitude: "79.4",
        postalCode: "517501",
        ip: "192.0.2.1"

    });

    assert.deepEqual(

        Object.keys(result).sort(),

        [
            "city",
            "countryCode",
            "region",
            "source"
        ]
    );
});

test("Location metadata immutable", () => {

    assert.equal(

        Object.isFrozen(
            read({country:"IN"})
        ),

        true
    );
});