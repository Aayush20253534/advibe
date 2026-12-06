import assert from "node:assert/strict";
import test from "node:test";
import { matchesPilotCity } from "../src/config/pilot-city.js";

test("pilot driver checks match DB name or slug without a hardcoded default",()=>{
  const pilot={name:"Example City",slug:"example-city"};
  assert.equal(matchesPilotCity(null,"example-city"),false);
  assert.equal(matchesPilotCity(pilot,null),false);
  assert.equal(matchesPilotCity(pilot,"Example"),false);
  assert.equal(matchesPilotCity(pilot,"Another City"),false);
  assert.equal(matchesPilotCity(pilot,"  eXAMPLE CiTY "),true);
  assert.equal(matchesPilotCity(pilot,"exAmple-City"),true);
});
