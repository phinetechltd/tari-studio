import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { friendlyStatus } from "./friendly-errors";

describe("friendly error fallbacks", () => {
  it("explains every common failure in plain words, never with a status code", () => {
    for (const status of [0, 400, 401, 402, 403, 404, 409, 413, 422, 429, 500, 502, 503, 504, 418]) {
      const text = friendlyStatus(status);
      assert.ok(text.length > 10, `${status} has a message`);
      if (status >= 100) assert.ok(!text.includes(String(status)), `${status}: no status codes in what people read`);
    }
    assert.match(friendlyStatus(413), /too large/);
    assert.match(friendlyStatus(0), /connection/);
    assert.match(friendlyStatus(401), /Sign in/);
  });
});
