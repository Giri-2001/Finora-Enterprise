(function () {
    "use strict";

    if (
        window.top !== window ||
        location.origin !== "https://localhost" ||
        window.isSecureContext !== true
    ) {
        return;
    }

    let lastSent = "";
    let scheduled = false;

    function normalizeColor(input) {

        const value = String(input || "").trim();

        if (/^#[0-9a-f]{6}$/i.test(value)) {
            return value.toUpperCase();
        }

        if (/^#[0-9a-f]{3}$/i.test(value)) {
            return (
                "#" +
                value.slice(1).split("").map(
                    digit => digit + digit
                ).join("")
            ).toUpperCase();
        }

        const match = value.match(
            /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i
        );

        if (!match) return null;

        const channels = match.slice(1).map(Number);

        if (channels.some(channel => channel > 255)) {
            return null;
        }

        return (
            "#" +
            channels.map(
                channel => channel.toString(16).padStart(2, "0")
            ).join("")
        ).toUpperCase();
    }

    function synchronize(force) {

        if (document.visibilityState === "hidden") {
            return;
        }

        const root = document.documentElement;

        if (!root) return;

        const native = window.PaisaruleAppearanceNative;

        if (
            !native ||
            typeof native.postMessage !== "function"
        ) {
            return;
        }

        const style = getComputedStyle(root);

        const color = normalizeColor(
            style.getPropertyValue(
                "--finora-theme-background-page"
            )
        );

        if (!color) return;

        if (!force && color === lastSent) return;

        try {
            native.postMessage(color);
            lastSent = color;
        } catch {
            lastSent = "";
        }
    }

    function schedule() {

        if (scheduled) return;

        scheduled = true;

        requestAnimationFrame(() => {
            scheduled = false;
            synchronize(false);
        });
    }

    function start() {

        const root = document.documentElement;

        if (!root) return;

        const observer = new MutationObserver(schedule);

        observer.observe(root, {
            attributes: true,
            attributeFilter: [
                "style", "class", "data-theme"
            ]
        });

        if (document.body) {
            observer.observe(document.body, {
                attributes: true,
                attributeFilter: [
                    "style", "class", "data-theme"
                ]
            });
        }

        synchronize(true);

        // Bounded startup synchronization.
        // No continuous background polling.

        [100, 350, 1000, 2000, 4000].forEach(delay => {
            setTimeout(() => synchronize(true), delay);
        });
    }

    document.addEventListener(
        "visibilitychange",
        () => {
            if (document.visibilityState === "visible") {
                synchronize(true);
            }
        }
    );

    window.addEventListener("pageshow", () => {
        synchronize(true);
    });

    window.addEventListener("focus", () => {
        synchronize(true);
    });

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            start,
            { once: true }
        );
    } else {
        start();
    }
})();