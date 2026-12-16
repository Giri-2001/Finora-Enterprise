"use strict";

const HEALTH_URL =
  "https://api.paisarule.com/db-health";

const HEALTH_CHANNEL =
  "paisarule:cloud:health";

function unavailable() {

  return Object.freeze({

    success:false,

    status:"UNAVAILABLE",

    httpStatus:503
  });
}

function createCloudHealth() {

  let pending = null;

  async function request() {

    const controller =
      new AbortController();

    const timeout = setTimeout(

      () => controller.abort(),

      10000
    );

    try {

      const response = await fetch(

        HEALTH_URL,

        {

          method:"GET",

          redirect:"error",

          credentials:"omit",

          cache:"no-store",

          headers:{

            Accept:"application/json"
          },

          signal:controller.signal
        }
      );

      if (

        response.status !== 200 ||

        !response.body

      ) {

        return unavailable();
      }

      const reader =
        response.body.getReader();

      const decoder =
        new TextDecoder("utf-8",{fatal:true});

      let total = 0;
      let text = "";

      try {

        while (true) {

          const part = await reader.read();

          if (part.done) break;

          total += part.value.byteLength;

          if (total > 8192) {

            await reader.cancel();

            return unavailable();
          }

          text += decoder.decode(

            part.value,

            {stream:true}
          );
        }

        text += decoder.decode();

      } finally {

        reader.releaseLock();
      }

      const data = JSON.parse(text);

      if (

        data.success !== true ||

        data.brand !== "PAISARULE" ||

        data.service !== "paisarule-cloud-api" ||

        data.database !== "CONNECTED" ||

        data.status !== "READY"

      ) {

        return unavailable();
      }

      return Object.freeze({

        success:true,

        httpStatus:200,

        brand:data.brand,

        service:data.service,

        database:data.database,

        status:data.status
      });

    } catch {

      return unavailable();

    } finally {

      clearTimeout(timeout);

      controller.abort();
    }
  }

  function check() {

    if (pending) return pending;

    pending = request().finally(() => {

      pending = null;
    });

    return pending;
  }

  return Object.freeze({check});
}

function trustedHealthUrl(value) {

  try {

    const url = new URL(value);

    return (

      url.protocol === "paisarule-app:" &&

      url.hostname === "app" &&

      url.port === "" &&

      url.username === "" &&

      url.password === "" &&

      url.search === "" &&

      url.hash === "" &&

      [
        "/index.html",
        "/",
        "/business-registration/"
      ].includes(url.pathname)
    );

  } catch {

    return false;
  }
}
function mountCloudHealth({

  ipcMain,

  webContents

}) {

  const health = createCloudHealth();

  function trusted(event) {

    try {

      return (

        !webContents.isDestroyed() &&

        event.sender === webContents &&

        event.senderFrame ===
          webContents.mainFrame &&

        trustedHealthUrl(event.senderFrame.url)
      );

    } catch {

      return false;
    }
  }

  ipcMain.handle(

    HEALTH_CHANNEL,

    async (event,...args) => {

      if (

        args.length !== 0 ||

        !trusted(event)

      ) {

        return unavailable();
      }

      const result = await health.check();

      return trusted(event)

        ? result

        : unavailable();
    }
  );

  return () => {

    ipcMain.removeHandler(
      HEALTH_CHANNEL
    );
  };
}

module.exports = Object.freeze({

  createCloudHealth,

  mountCloudHealth
});