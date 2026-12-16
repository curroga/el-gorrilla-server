// The server only starts listening once the database is ready (server.js awaits
// db/index.js): connected and with the unique indexes built, so a signup race
// right after start-up cannot store two users with the same username.
import { beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { connected } from "./helpers.mjs";

beforeAll(connected);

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

// server.js must not open the port when the database cannot be prepared.
describe("server.js start-up failures", () => {
  const { spawn } = require("node:child_process");
  const path = require("node:path");
  const net = require("node:net");

  const freePort = () =>
    new Promise((resolve) => {
      const srv = net.createServer().listen(0, () => {
        const { port } = srv.address();
        srv.close(() => resolve(port));
      });
    });

  // Runs server.js with the given database URI and returns its exit code and output.
  const runServer = async (uri) => {
    const port = await freePort();
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
        env: { ...process.env, MONGODB_URI: uri, PORT: String(port), TOKEN_SECRET: "t" },
      });
      let output = "";
      child.stdout.on("data", (d) => (output += d));
      child.stderr.on("data", (d) => (output += d));
      const timer = setTimeout(() => child.kill(), 20000);
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve({ code, output });
      });
    });
  };

  const otherDb = (name) => process.env.MONGODB_URI.replace("/el-gorrilla-test", `/${name}`);

  it("exits with code 1 without listening when the database is unreachable", async () => {
    const { code, output } = await runServer("mongodb://127.0.0.1:1/x?serverSelectionTimeoutMS=500");

    expect(code).toBe(1);
    expect(output).toContain("Error connecting to mongo");
    expect(output).not.toContain("Server listening");
  }, 30000);

  it("exits with code 1 and explains it when existing users have duplicate usernames", async () => {
    const mongoose = require("mongoose");
    const db = mongoose.connection.useDb("el-gorrilla-dupes", { useCache: false });
    await db.collection("users").insertMany([
      { username: "maria", email: "a@test.com", password: "x" },
      { username: "maria", email: "b@test.com", password: "x" },
    ]);

    try {
      const { code, output } = await runServer(otherDb("el-gorrilla-dupes"));

      expect(code).toBe(1);
      expect(output).toContain("No se puede crear el índice único: hay usuarios duplicados");
      expect(output).not.toContain("Server listening");
      // nothing is deleted or changed: both accounts are still there
      expect(await db.collection("users").countDocuments({ username: "maria" })).toBe(2);
    } finally {
      await db.dropDatabase();
    }
  }, 30000);
});
