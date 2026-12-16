const SOURCE = "CLOUDFLARE_IP_APPROXIMATE";

function cleanText(value) {

    if (typeof value !== "string") {
        return null;
    }

    const text = value.normalize("NFC").trim();

    if (
        !text ||
        text.length > 128 ||
        /[\u0000-\u001f\u007f<>]/.test(text) ||
        /[\u202a-\u202e\u2066-\u2069]/.test(text)
    ) {
        return null;
    }

    return text;
}

export function readEdgeLocation(
    request,
    {trustedIngress = false} = {}
) {

    const unavailable = Object.freeze({

        city: null,
        region: null,
        countryCode: null,
        source: null

    });

    // Trusted ingress must be established by the
    // actual production gateway, never HTTP JSON.

    if (
        trustedIngress !== true ||
        !request?.cf ||
        typeof request.cf.colo !== "string" ||
        !/^[A-Z]{3}$/.test(request.cf.colo)
    ) {
        return unavailable;
    }

    // Read only Cloudflare-provided metadata.
    // Never accept caller-supplied location headers.

    const city = cleanText(request.cf.city);
    const region = cleanText(request.cf.region);

    const country = request.cf.country;

    const countryCode =
        typeof country === "string" &&
        /^[A-Z]{2}$/.test(country) &&
        !["XX", "T1", "ZZ"].includes(country)
            ? country
            : null;

    if (!city && !region && !countryCode) {
        return unavailable;
    }

    // No IP address, coordinates, postal code,
    // GPS permission or third-party lookup.

    return Object.freeze({

        city,
        region,
        countryCode,
        source: SOURCE

    });
}