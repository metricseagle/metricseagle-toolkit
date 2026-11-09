// T060: preloaded with NODE_OPTIONS=--require. Records every outbound connection and DNS lookup
// the CLI makes into the file named by METRICSEAGLE_TEST_CONNECT_LOG.
"use strict";
const fs = require("node:fs");
const net = require("node:net");
const tls = require("node:tls");
const dns = require("node:dns");

const file = process.env.METRICSEAGLE_TEST_CONNECT_LOG;
const record = (kind, host, port) => {
  if (file) fs.appendFileSync(file, `${kind} ${host} ${port}\n`);
};

function target(args) {
  const [a, b] = args;
  if (a && typeof a === "object") return [a.host ?? a.hostname ?? "localhost", a.port ?? a.path];
  return [typeof b === "string" ? b : "localhost", a];
}

for (const [mod, name, kind] of [
  [net, "connect", "net"],
  [net, "createConnection", "net"],
  [tls, "connect", "tls"],
]) {
  const original = mod[name];
  mod[name] = function (...args) {
    const [host, port] = target(args);
    record(kind, host, port);
    return original.apply(this, args);
  };
}

const originalLookup = dns.lookup;
dns.lookup = function (hostname, ...rest) {
  record("dns", hostname, "-");
  return originalLookup.call(this, hostname, ...rest);
};
