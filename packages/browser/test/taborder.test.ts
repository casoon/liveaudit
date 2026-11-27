import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { tabOrder } from "../src/taborder.ts";

test("positive tabindex zuerst, dann Baumreihenfolge; Unerreichbares fehlt", () => {
  const { document } = new JSDOM(`<body>
    <button id="a"></button>
    <a id="b" href="#"></a>
    <div id="c" tabindex="2"></div>
    <button id="d" tabindex="1"></button>
    <button id="e" disabled></button>
    <div id="f" tabindex="-1"></div>
    <div id="g" tabindex="1"></div>
  </body>`).window;
  const karte = new Map([...document.body.querySelectorAll("*")].map((el, i) => [i, el]));
  assert.deepEqual(
    tabOrder(karte).map((el) => el.id),
    ["d", "g", "c", "a", "b"],
  );
});
