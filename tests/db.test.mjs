// The server only starts listening once the database is ready (server.js awaits
// db/index.js): connected and with the unique indexes built, so a signup race
// right after start-up cannot store two users with the same username.
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import "./helpers.mjs";

const require = createRequire(import.meta.url);

describe("db/index.js", () => {
  it("exports a promise that resolves once the unique username and email indexes exist", async () => {
    const ready = require("../db");
    expect(typeof ready.then).toBe("function");

    await ready;

    const User = require("../models/User.model");
    const indexes = await User.collection.indexes();
    const uniqueFields = indexes.filter((idx) => idx.unique).flatMap((idx) => Object.keys(idx["key"]));
    expect(uniqueFields).toEqual(expect.arrayContaining(["username", "email"]));
  });
});
