import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const AUDIT_EVENT_TYPES = [
  "deployment.submitted",
  "policy.evaluated",
  "evidence.submitted",
  "review.approved",
  "review.rejected",
  "permit.issued",
  "permit.rejected",
  "deployment.executed",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

const auditEventSchema = new Schema(
  {
    sequence: { type: Number, required: true, unique: true, immutable: true },
    deploymentId: {
      type: Schema.Types.ObjectId,
      ref: "DeploymentRequest",
      default: null,
      immutable: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    actorRole: { type: String, required: true, immutable: true },
    eventType: {
      type: String,
      enum: AUDIT_EVENT_TYPES,
      required: true,
      immutable: true,
    },
    payload: { type: Schema.Types.Mixed, required: true, immutable: true },
    previousHash: { type: String, required: true, immutable: true },
    hash: { type: String, required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  {
    collection: "audit_events",
    versionKey: false,
    timestamps: false,
  }
);

auditEventSchema.index({ deploymentId: 1, sequence: 1 });

function rejectMutation(): never {
  throw new Error("audit_events collection is append-only");
}

for (const hook of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "findOneAndReplace",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
] as const) {
  auditEventSchema.pre(hook, rejectMutation);
}

export type AuditEventDoc = InferSchemaType<typeof auditEventSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const AuditEvent: Model<AuditEventDoc> =
  mongoose.models.AuditEvent ||
  mongoose.model<AuditEventDoc>("AuditEvent", auditEventSchema);
