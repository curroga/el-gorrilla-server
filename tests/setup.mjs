// Runs before each test file: start a throwaway MongoDB and set the env the
// app reads at import time (db/index.js and the auth middleware).
// The API uses transactions, which need a replica set: a single-node one is enough.
import { afterAll, afterEach } from "vitest";
import { createRequire } from "node:module";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const require = createRequire(import.meta.url);

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
process.env.MONGODB_URI = mongo.getUri("el-gorrilla-test");
process.env.TOKEN_SECRET = "test-secret";

const mongoose = require("mongoose");

afterEach(async () => {
  const { collections } = mongoose.connection;
  for (const name of Object.keys(collections)) {
    await collections[name].deleteMany({});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
