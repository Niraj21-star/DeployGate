import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import type { Express } from "express";
import request from "supertest";
import { createApp } from "../../server/src/app.js";
import type { AppConfig } from "../../server/src/config.js";
import { connectDatabase, disconnectDatabase } from "../../server/src/db.js";
import { AuditEvent } from "../../server/src/models/AuditEvent.js";
import { DeploymentRequest } from "../../server/src/models/DeploymentRequest.js";
import { ExecutionPermit } from "../../server/src/models/ExecutionPermit.js";
import { User } from "../../server/src/models/User.js";

export interface TestContext {
  mongod: MongoMemoryServer;
  app: Express;
  config: AppConfig;
  devCreds: { name: string; email: string; password: string };
  reviewerCreds: { name: string; email: string; password: string };
}

export async function setupTestEnv(): Promise<TestContext> {
  process.env.NODE_ENV = "test";
  const mongod = await MongoMemoryServer.create({
    instance: { dbName: "deploygate_test" },
  });
  const uri = mongod.getUri("deploygate_test");

  const config: AppConfig = {
    nodeEnv: "test",
    port: 0,
    publicBaseUrl: "http://localhost:4000",
    corsOrigin: "http://localhost:5173",
    cookieSecure: false,
    mongodbUri: uri,
    jwtSecret: crypto.randomBytes(32).toString("hex"),
    jwtExpiresIn: "1h",
    jwtMaxAgeMs: 60 * 60 * 1000,
    permitSecret: crypto.randomBytes(32).toString("hex"),
    simulatorStepDelayMs: 0,
    appVersion: "1.0.0",
  };

  await connectDatabase(uri);
  const app = createApp(config);

  const devCreds = {
    name: "Test Developer",
    email: "dev@test.local",
    password: "TestDevPassword!123",
  };
  const reviewerCreds = {
    name: "Test Reviewer",
    email: "reviewer@test.local",
    password: "TestRevPassword!123",
  };

  return { mongod, app, config, devCreds, reviewerCreds };
}

export async function resetAndSeedTestDb(ctx: TestContext): Promise<void> {
  await Promise.all([
    AuditEvent.collection.deleteMany({}),
    ExecutionPermit.collection.deleteMany({}),
    DeploymentRequest.collection.deleteMany({}),
    User.collection.deleteMany({}),
  ]);

  const [devHash, revHash] = await Promise.all([
    bcrypt.hash(ctx.devCreds.password, 4),
    bcrypt.hash(ctx.reviewerCreds.password, 4),
  ]);

  await User.create([
    {
      name: ctx.devCreds.name,
      email: ctx.devCreds.email,
      passwordHash: devHash,
      role: "developer",
    },
    {
      name: ctx.reviewerCreds.name,
      email: ctx.reviewerCreds.email,
      passwordHash: revHash,
      role: "reviewer",
    },
  ]);
}

export async function teardownTestEnv(ctx: TestContext): Promise<void> {
  await disconnectDatabase();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
  await ctx.mongod.stop();
}

export async function loginAgent(
  app: Express,
  email: string,
  password: string
) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Test login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
}
