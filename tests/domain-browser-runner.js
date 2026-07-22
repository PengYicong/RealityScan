import * as PanoDomain from "../src/domain/index.js";
import registerPanoDomainTests from "./domain-cases.js";

(function runBrowserDomainTests() {
    const results = [];
    const test = (name, callback) => {
        try {
            callback();
            results.push({ name, passed: true });
        } catch (error) {
            results.push({ name, passed: false, error });
        }
    };
    const fail = message => { throw new Error(message); };
    const assert = {
        equal(actual, expected) {
            if (!Object.is(actual, expected)) {
                fail(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
            }
        },
        deepEqual(actual, expected) {
            const actualJson = JSON.stringify(actual);
            const expectedJson = JSON.stringify(expected);
            if (actualJson !== expectedJson) {
                fail(`Expected ${expectedJson}, received ${actualJson}`);
            }
        },
        match(actual, expression) {
            if (typeof actual !== "string" || !expression.test(actual)) {
                fail(`Expected ${JSON.stringify(actual)} to match ${expression}`);
            }
        },
        ok(value) {
            if (!value) fail(`Expected a truthy value, received ${JSON.stringify(value)}`);
        },
    };

    registerPanoDomainTests(test, assert, PanoDomain);
    const list = document.getElementById("results");
    results.forEach(result => {
        const item = document.createElement("li");
        item.className = result.passed ? "pass" : "fail";
        item.textContent = result.passed
            ? `PASS — ${result.name}`
            : `FAIL — ${result.name}\n${result.error.stack || result.error.message}`;
        list.appendChild(item);
    });
    const failed = results.filter(result => !result.passed);
    const summary = document.getElementById("summary");
    summary.textContent = `${results.length - failed.length}/${results.length} tests passed`;
    summary.className = failed.length === 0 ? "pass" : "fail";
    document.documentElement.dataset.testStatus = failed.length === 0 ? "passed" : "failed";
    window.domainTestResults = results;
})();
