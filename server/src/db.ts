import mongoose from "mongoose";

export async function connectDatabase(mongodbUri: string): Promise<void> {
  mongoose.set("strictQuery", true);
  await mongoose.connect(mongodbUri, {
    autoIndex: true,
    serverSelectionTimeoutMS: 10000,
  });
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

export function getDatabaseStatus(): "connected" | "disconnected" {
  return mongoose.connection.readyState === 1 ? "connected" : "disconnected";
}
