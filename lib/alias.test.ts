import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasFromName, validAlias } from "./alias.ts";

test("address preview from a name matches the database's rule", () => {
  assert.equal(aliasFromName("  James  Hou"), "james");
  assert.equal(aliasFromName("Ó'Brien"), "brien");
  assert.equal(aliasFromName("Info Desk"), "info2");
  assert.equal(aliasFromName("李"), null);
  assert.ok(validAlias("james.h") && !validAlias("notify") && !validAlias("-x") && !validAlias("A"));
});
