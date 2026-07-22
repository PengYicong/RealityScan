"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const domain = require("../domain.js");
const registerDomainTests = require("./domain-cases.js");

registerDomainTests(test, assert, domain);
