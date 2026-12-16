// MongoDB URI shared by the app (db/index.js) and the maintenance scripts.
// The API uses transactions, so MongoDB must be a replica set (Atlas already is one).
// Without MONGODB_URI it falls back to the local Docker replica set (docker-compose.yml).
const MONGO_URI =
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/el-gorrilla-server?directConnection=true";

module.exports = MONGO_URI;
