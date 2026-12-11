// MongoDB URI shared by the app (db/index.js) and the maintenance scripts.
// Without MONGODB_URI it falls back to the local Docker setup (docker-compose.yml).
const MONGO_URI =
  process.env.MONGODB_URI || "mongodb://root:password@127.0.0.1:27017/el-gorrilla-server?authSource=admin";

module.exports = MONGO_URI;
