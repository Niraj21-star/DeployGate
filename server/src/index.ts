import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { connectDatabase, disconnectDatabase } from "./db.js";

async function main(): Promise<void> {
  const config = loadConfig();
  await connectDatabase(config.mongodbUri);

  const app = createApp(config);
  const server = app.listen(config.port, () => {
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "info",
        message: "DeployGate server listening",
        port: config.port,
        env: config.nodeEnv,
        version: config.appVersion,
      })
    );
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "info",
        message: `Received ${signal}, shutting down`,
      })
    );
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      message: err instanceof Error ? err.message : String(err),
    })
  );
  process.exit(1);
});
