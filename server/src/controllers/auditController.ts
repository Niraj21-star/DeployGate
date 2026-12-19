import mongoose from "mongoose";
import type { Request, Response } from "express";
import { AuditEvent } from "../models/AuditEvent.js";
import { DeploymentRequest } from "../models/DeploymentRequest.js";
import { User } from "../models/User.js";
import type { ListAuditQuery } from "../schemas/audit.js";
import { verifyStoredAuditChain } from "../services/auditStore.js";

export function createAuditController() {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const { page, limit } = req.query as unknown as ListAuditQuery;
      const skip = (page - 1) * limit;

      const [total, docs] = await Promise.all([
        AuditEvent.countDocuments({}),
        AuditEvent.find({})
          .sort({ sequence: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
      ]);

      const actorIds = [
        ...new Set(
          docs
            .map((doc) => doc.actorId.toString())
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
        ),
      ];
      const users =
        actorIds.length > 0
          ? await User.find(
              { _id: { $in: actorIds } },
              { name: 1, email: 1 }
            ).lean()
          : [];
      const userMap = new Map(
        users.map((u) => [u._id.toString(), { name: u.name, email: u.email }])
      );

      const events = docs.map((doc) => {
        const actorInfo = userMap.get(doc.actorId.toString());
        return {
          id: doc._id.toString(),
          sequence: doc.sequence,
          deploymentId: doc.deploymentId ? doc.deploymentId.toString() : null,
          actorId: doc.actorId.toString(),
          actorRole: doc.actorRole,
          actorName: actorInfo?.name ?? null,
          actorEmail: actorInfo?.email ?? null,
          eventType: doc.eventType,
          payload: doc.payload,
          previousHash: doc.previousHash,
          hash: doc.hash,
          createdAt: doc.createdAt,
        };
      });

      res.status(200).json({
        events,
        pagination: {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        },
      });
    },

    async verify(_req: Request, res: Response): Promise<void> {
      const result = await verifyStoredAuditChain();
      res.status(200).json(result);
    },

    async metrics(_req: Request, res: Response): Promise<void> {
      const [verdictRows, statusRows, total] = await Promise.all([
        DeploymentRequest.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$verdict", count: { $sum: 1 } } },
        ]),
        DeploymentRequest.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        DeploymentRequest.countDocuments({}),
      ]);

      const byVerdict = {
        APPROVE: 0,
        CONDITIONAL: 0,
        ESCALATE: 0,
        BLOCK: 0,
      };
      for (const row of verdictRows) {
        if (row._id in byVerdict) {
          byVerdict[row._id as keyof typeof byVerdict] = row.count;
        }
      }

      const byStatus = {
        pending: 0,
        ready: 0,
        blocked: 0,
        executed: 0,
      };
      for (const row of statusRows) {
        if (row._id in byStatus) {
          byStatus[row._id as keyof typeof byStatus] = row.count;
        }
      }

      res.status(200).json({
        total,
        byVerdict,
        byStatus,
      });
    },
  };
}
