"use strict";

const deny = () => {
  throw Error("R199S5_EXTERNAL_NETWORK_DENIED");
};

globalThis.fetch = deny;
require("node:net").Socket.prototype.connect = deny;
require("node:tls").connect = deny;