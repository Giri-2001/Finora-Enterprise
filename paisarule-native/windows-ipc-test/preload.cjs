"use strict";

const {
  contextBridge,
  ipcRenderer
} = require("electron");

contextBridge.exposeInMainWorld(
  "paisaruleNative",
  Object.freeze({

    sessionStatus: () =>
      ipcRenderer.invoke(
        "paisarule:cloud:session-status"
      ),

    connectivity: () =>
      ipcRenderer.invoke(
        "paisarule:cloud:connectivity"
      )
  })
);