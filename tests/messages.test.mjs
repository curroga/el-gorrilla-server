// Every custom `cast` message declared in a schema must be registered in
// models/messages.js, or the error handler would not send it to the client.
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { Calles, Cars, Eventos, User } from "./helpers.mjs";

const { CUSTOM_CAST_MESSAGES } = createRequire(import.meta.url)("../models/messages");

describe("custom cast messages", () => {
  it("are all registered in CUSTOM_CAST_MESSAGES", () => {
    const declared = [Calles, Cars, Eventos, User].flatMap((model) =>
      Object.values(model.schema.paths)
        .map((path) => path.options.cast)
        .filter((cast) => typeof cast === "string")
    );

    expect(declared.length).toBeGreaterThan(0);
    for (const message of declared) expect(CUSTOM_CAST_MESSAGES.has(message)).toBe(true);
  });
});
