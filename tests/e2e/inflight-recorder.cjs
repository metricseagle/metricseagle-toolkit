// T057: preloaded with NODE_OPTIONS=--require. Measures, inside the CLI process, the highest
// number of HTTP requests in flight at once (from the call until the response ends or fails),
// and writes it to METRICSEAGLE_TEST_INFLIGHT_LOG on exit. The server cannot measure this
// exactly: it sees the next request before it finishes writing the previous response.
"use strict";
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");

let open = 0;
let peak = 0;

for (const mod of [http, https]) {
  const original = mod.request;
  mod.request = function (...args) {
    const req = original.apply(this, args);
    open++;
    peak = Math.max(peak, open);
    let done = false;
    const finish = () => {
      if (!done) open--;
      done = true;
    };
    req.on("response", (res) => {
      res.on("end", finish);
      res.on("close", finish);
    });
    req.on("error", finish);
    req.on("close", () => {
      // A request that closes without a response (aborted) is no longer in flight.
      if (!req.res) finish();
    });
    return req;
  };
}

process.on("exit", () => {
  const file = process.env.METRICSEAGLE_TEST_INFLIGHT_LOG;
  if (file) fs.writeFileSync(file, String(peak));
});
