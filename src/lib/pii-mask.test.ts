import { test } from "node:test";
import assert from "node:assert/strict";
import { isMasked, maskEmail, maskName } from "./pii-mask";

test("P-14 e-mail mascarado", () => {
  assert.equal(maskEmail("diogo@gmail.com"), "di•••@gmail.com");
  assert.equal(maskEmail("ana@x.com"), "a•••@x.com");
  assert.equal(maskEmail("a@x.com"), "a•••@x.com");
  assert.equal(maskEmail(""), "");
  assert.equal(maskEmail(null), "");
  assert.ok(!maskEmail("diogo.araujo@gmail.com").includes("ogo.araujo"));
});

test("P-14 nome mascarado", () => {
  assert.equal(maskName("Diogo Araujo Silva"), "D••• A••• S•••");
  assert.equal(maskName("  "), null);
  assert.equal(maskName(null), null);
});

test("P-14 valor mascarado não pode ser gravado", () => {
  assert.ok(isMasked(maskEmail("diogo@gmail.com")));
  assert.ok(isMasked("D••• A•••"));
  assert.ok(!isMasked("diogo@gmail.com"));
});
