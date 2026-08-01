#!/usr/bin/env bun
import { loadConfig } from "./config";
import { startServer } from "./server";

const config = loadConfig();
const handle = startServer(config);
console.log(`omp-server v${config.version} listening on ${handle.url}`);
