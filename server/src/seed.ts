import bcrypt from "bcryptjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { connectDatabase, disconnectDatabase } from "./db.js";
import { User, type UserRole } from "./models/User.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const BCRYPT_ROUNDS = 10;

interface SeedAccount {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}

function requireSeedEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required seed environment variable: ${name}`);
  }
  return value;
}

async function upsertAccount(account: SeedAccount): Promise<"created" | "updated"> {
  const email = account.email.toLowerCase();
  const passwordHash = await bcrypt.hash(account.password, BCRYPT_ROUNDS);
  const existing = await User.findOne({ email });

  if (existing) {
    existing.name = account.name;
    existing.role = account.role;
    existing.passwordHash = passwordHash;
    await existing.save();
    return "updated";
  }

  await User.create({
    name: account.name,
    email,
    passwordHash,
    role: account.role,
  });
  return "created";
}

async function main(): Promise<void> {
  const mongodbUri = requireSeedEnv("MONGODB_URI");
  const accounts: SeedAccount[] = [
    {
      name: process.env.SEED_DEV_NAME?.trim() || "Demo Developer",
      email: requireSeedEnv("SEED_DEV_EMAIL"),
      password: requireSeedEnv("SEED_DEV_PASSWORD"),
      role: "developer",
    },
    {
      name: process.env.SEED_REVIEWER_NAME?.trim() || "Demo Reviewer",
      email: requireSeedEnv("SEED_REVIEWER_EMAIL"),
      password: requireSeedEnv("SEED_REVIEWER_PASSWORD"),
      role: "reviewer",
    },
  ];

  await connectDatabase(mongodbUri);
  try {
    for (const account of accounts) {
      const outcome = await upsertAccount(account);
      console.log(
        JSON.stringify({
          level: "info",
          message: `Seed account ${outcome}`,
          email: account.email.toLowerCase(),
          role: account.role,
        })
      );
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      level: "error",
      message: err instanceof Error ? err.message : String(err),
    })
  );
  process.exit(1);
});
