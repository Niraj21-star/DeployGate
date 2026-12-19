import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const executionPermitSchema = new Schema(
  {
    deploymentId: {
      type: Schema.Types.ObjectId,
      ref: "DeploymentRequest",
      required: true,
    },
    issuedTo: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    requestDigest: { type: String, required: true, immutable: true },
    tokenHash: { type: String, required: true, unique: true, immutable: true },
    expiresAt: { type: Date, required: true, immutable: true },
    consumedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), immutable: true },
  },
  {
    collection: "execution_permits",
    versionKey: false,
    timestamps: false,
  }
);

executionPermitSchema.index({ deploymentId: 1, createdAt: -1 });

export type ExecutionPermitDoc = InferSchemaType<
  typeof executionPermitSchema
> & {
  _id: mongoose.Types.ObjectId;
};

export const ExecutionPermit: Model<ExecutionPermitDoc> =
  mongoose.models.ExecutionPermit ||
  mongoose.model<ExecutionPermitDoc>("ExecutionPermit", executionPermitSchema);
