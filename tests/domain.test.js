import test from "node:test";
import assert from "node:assert/strict";
import * as domain from "../src/domain/index.js";
import registerDomainTests from "./domain-cases.js";

registerDomainTests(test, assert, domain);
