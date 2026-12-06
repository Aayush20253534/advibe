import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the advertiser support dropdown covers every canonical non-device category", () => {
  const prisma = readFileSync(new URL("../backend/prisma/schema.prisma", import.meta.url), "utf8");
  const data = readFileSync(new URL("../src/data/support-categories.ts", import.meta.url), "utf8");
  const enumBody = /enum SupportCategory\s*\{([^}]+)\}/.exec(prisma)?.[1];
  assert.ok(enumBody);
  const values = enumBody.trim().split(/\s+/).filter((id) => id !== "DEVICE");
  const options = [...data.matchAll(/\["([A-Z_]+)", "([^"]+)"\]/g)];
  assert.deepEqual(options.map((match) => match[1]), values);
  assert.ok(options.some((match) => match[1] === "OTHER"));
  assert.equal(new Set(options.map((match) => match[2])).size, options.length);
});
