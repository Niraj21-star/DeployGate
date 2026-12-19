import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const ENVIRONMENTS = ["staging", "production"] as const;
export const CHANGE_TYPES = ["minor", "major"] as const;
export const VERDICTS = ["APPROVE", "CONDITIONAL", "ESCALATE", "BLOCK"] as const;
export const DEPLOYMENT_STATUSES = [
  "pending",
  "ready",
  "blocked",
  "executed",
] as const;

const executionStepSchema = new Schema(
  {
    name: { type: String, required: true },
    status: { type: String, enum: ["completed"], required: true },
    timestamp: { type: Date, required: true },
    detail: { type: String, required: true },
  },
  { _id: false }
);

const deploymentRequestSchema = new Schema(
  {
    service: { type: String, required: true, trim: true, maxlength: 100 },
    version: { type: String, required: true, trim: true, maxlength: 64 },
    environment: { type: String, enum: ENVIRONMENTS, required: true },
    changeType: { type: String, enum: CHANGE_TYPES, required: true },
    imageTag: { type: String, required: true, trim: true, maxlength: 256 },
    locChanged: { type: Number, required: true, min: 0 },
    hasDbMigration: { type: Boolean, required: true },
    hasRollbackPlan: { type: Boolean, required: true },
    stagingSoakMinutes: { type: Number, required: true, min: 0 },
    testsPassed: { type: Boolean, required: true },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    verdict: { type: String, enum: VERDICTS, required: true },
    riskScore: { type: Number, required: true, min: 0, max: 100 },
    reasons: { type: [String], required: true, default: [] },
    triggeredRules: { type: [String], required: true, default: [] },
    requirements: { type: [String], required: true, default: [] },
    status: { type: String, enum: DEPLOYMENT_STATUSES, required: true },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewNote: { type: String, default: null, maxlength: 1000 },
    executionSteps: { type: [executionStepSchema], default: [] },
    executedAt: { type: Date, default: null },
  },
  {
    collection: "deployment_requests",
    versionKey: false,
    timestamps: true,
  }
);

deploymentRequestSchema.index({ createdAt: -1 });
deploymentRequestSchema.index({ status: 1 });

export type DeploymentRequestDoc = InferSchemaType<
  typeof deploymentRequestSchema
> & {
  _id: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const DeploymentRequest: Model<DeploymentRequestDoc> =
  mongoose.models.DeploymentRequest ||
  mongoose.model<DeploymentRequestDoc>(
    "DeploymentRequest",
    deploymentRequestSchema
  );
