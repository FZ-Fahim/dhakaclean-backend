import { Router, Request, Response } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { CollectionRequest, IRequestWasteItem } from "../models/CollectionRequest";
import { RecyclingCenter } from "../models/RecyclingCenter";
import { createNotification } from "../utils/notify";

const router = Router();

router.use(authenticate, requireRole("operator"));

// GET /api/operator/overview
router.get("/overview", async (req: Request, res: Response) => {
  try {
    const operatorId = req.user!.id;

    const [
      totalAssigned,
      newAssigned,
      scheduledPickups,
      collectedRequests,
      completedRequests,
      weightAgg,
      categoryAgg,
      statusAgg,
    ] = await Promise.all([
      CollectionRequest.countDocuments({ operatorId }),
      CollectionRequest.countDocuments({ operatorId, status: "APPROVED" }),
      CollectionRequest.countDocuments({ operatorId, status: "SCHEDULED" }),
      CollectionRequest.countDocuments({
        operatorId,
        status: { $in: ["COLLECTED", "AWAITING_PAYMENT", "PAID"] },
      }),
      CollectionRequest.countDocuments({ operatorId, status: "COMPLETED" }),
      CollectionRequest.aggregate([
        { $match: { operatorId } },
        { $unwind: "$items" },
        { $group: { _id: null, totalWeight: { $sum: "$items.actualWeight" } } },
      ]),
      CollectionRequest.aggregate([
        { $match: { operatorId } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.categoryName",
            weight: { $sum: "$items.actualWeight" },
          },
        },
      ]),
      CollectionRequest.aggregate([
        { $match: { operatorId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    res.json({
      success: true,
      data: {
        stats: {
          totalAssigned,
          newAssigned,
          scheduledPickups,
          collectedRequests,
          completedRequests,
          totalCollectedWeight: weightAgg[0]?.totalWeight || 0,
        },
        charts: {
          wasteByCategory: categoryAgg.map((c) => ({
            category: c._id,
            weight: c.weight,
          })),
          statusDistribution: statusAgg.map((s) => ({
            status: s._id,
            count: s.count,
          })),
        },
      },
    });
  } catch (error) {
    console.error("Operator overview error:", error);
    res.status(500).json({ success: false, message: "Failed to load overview" });
  }
});

// GET /api/operator/requests
router.get("/requests", async (req: Request, res: Response) => {
  try {
    const operatorId = req.user!.id;
    const {
      search = "",
      status = "ALL",
      page = "1",
      limit = "10",
    } = req.query as Record<string, string>;

    const query: Record<string, unknown> = { operatorId };
    if (search.trim()) {
      const rx = { $regex: search.trim(), $options: "i" };
      query.$or = [{ requestNumber: rx }, { customerName: rx }, { areaName: rx }];
    }
    if (status && status !== "ALL") query.status = status;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));

    const [requests, total] = await Promise.all([
      CollectionRequest.find(query)
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
      CollectionRequest.countDocuments(query),
    ]);

    res.json({
      success: true,
      data: requests,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    console.error("Operator requests error:", error);
    res.status(500).json({ success: false, message: "Failed to load assigned requests" });
  }
});

// GET /api/operator/requests/:id
router.get("/requests/:id", async (req: Request, res: Response): Promise<void> => {
  const doc = await CollectionRequest.findOne({
    _id: req.params.id,
    operatorId: req.user!.id,
  });
  if (!doc) {
    res.status(404).json({ success: false, message: "Assigned request not found" });
    return;
  }
  res.json({ success: true, data: doc });
});

// PATCH /api/operator/requests/:id/schedule
router.patch(
  "/requests/:id/schedule",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { confirmedDate, confirmedTimeSlot } = req.body;
      if (!confirmedDate || !confirmedTimeSlot) {
        res.status(400).json({
          success: false,
          message: "Confirmed pickup date and time slot are required.",
        });
        return;
      }

      const doc = await CollectionRequest.findOne({
        _id: req.params.id,
        operatorId: req.user!.id,
      });
      if (!doc) {
        res.status(404).json({ success: false, message: "Assigned request not found" });
        return;
      }

      if (!["APPROVED", "SCHEDULED"].includes(doc.status)) {
        res.status(400).json({
          success: false,
          message: "Pickup can only be scheduled for approved requests.",
        });
        return;
      }

      doc.confirmedDate = new Date(confirmedDate);
      doc.confirmedTimeSlot = confirmedTimeSlot;
      doc.status = "SCHEDULED";
      doc.statusHistory.push({
        status: "SCHEDULED",
        note: `Pickup scheduled for ${confirmedDate} (${confirmedTimeSlot})`,
        updatedBy: req.user!.name,
        timestamp: new Date(),
      });
      await doc.save();

      await createNotification({
        userId: doc.customerId,
        title: "Pickup Scheduled",
        message: `Operator ${req.user!.name} scheduled your pickup (${doc.requestNumber}) for ${confirmedDate} (${confirmedTimeSlot}).`,
        type: "PICKUP_SCHEDULED",
        link: `/dashboard/requests/${doc._id}`,
      });

      res.json({ success: true, data: doc });
    } catch (error) {
      console.error("Schedule error:", error);
      res.status(500).json({ success: false, message: "Failed to confirm schedule" });
    }
  }
);

// PATCH /api/operator/requests/:id/collect
router.patch(
  "/requests/:id/collect",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { items, collectionProofImage, collectionNotes } = req.body as {
        items: Array<{ itemId?: string; categoryId?: string; actualWeight: number }>;
        collectionProofImage?: string;
        collectionNotes?: string;
      };

      const doc = await CollectionRequest.findOne({
        _id: req.params.id,
        operatorId: req.user!.id,
      });
      if (!doc) {
        res.status(404).json({ success: false, message: "Assigned request not found" });
        return;
      }

      if (!["APPROVED", "SCHEDULED"].includes(doc.status)) {
        res.status(400).json({
          success: false,
          message: "Collection can only be recorded for scheduled/approved requests.",
        });
        return;
      }

      if (!Array.isArray(items) || items.length !== doc.items.length) {
        res.status(400).json({
          success: false,
          message: "Actual weight must be provided for all waste categories.",
        });
        return;
      }

      let finalFee = 0;
      for (let i = 0; i < doc.items.length; i++) {
        const submitted = items[i];
        const actualWeight = Number(submitted?.actualWeight);
        if (!Number.isFinite(actualWeight) || actualWeight <= 0) {
          res.status(400).json({
            success: false,
            message: `Actual weight for ${doc.items[i].categoryName} must be greater than 0.`,
          });
          return;
        }
        doc.items[i].actualWeight = actualWeight;
        // Backend-only fee calculation using saved unitPrice
        finalFee += actualWeight * doc.items[i].unitPrice;
      }

      const MIN_COLLECTION_FEE_BDT = 75;
      const roundedFee = Math.round(finalFee * 100) / 100;
      doc.finalFee = Math.max(roundedFee, MIN_COLLECTION_FEE_BDT);
      doc.collectionDate = new Date();
      if (collectionProofImage) doc.collectionProofImage = collectionProofImage;
      if (collectionNotes) doc.collectionNotes = collectionNotes;

      const feeNote =
        roundedFee < MIN_COLLECTION_FEE_BDT
          ? `Final collection fee calculated: ৳${doc.finalFee} (minimum ৳${MIN_COLLECTION_FEE_BDT} pickup fee applied)`
          : `Final collection fee calculated: ৳${doc.finalFee}`;

      doc.statusHistory.push(
        {
          status: "COLLECTED",
          note: "Waste collected and actual weights recorded",
          updatedBy: req.user!.name,
          timestamp: new Date(),
        },
        {
          status: "AWAITING_PAYMENT",
          note: feeNote,
          updatedBy: "System",
          timestamp: new Date(),
        }
      );
      doc.status = "AWAITING_PAYMENT";
      await doc.save();

      await createNotification({
        userId: doc.customerId,
        title: "Waste Collected — Payment Ready",
        message: `Your waste (${doc.requestNumber}) was collected. Final fee is ৳${doc.finalFee}. Please complete payment.`,
        type: "PAYMENT_REQUIRED",
        link: `/dashboard/requests/${doc._id}`,
      });

      res.json({ success: true, data: doc });
    } catch (error) {
      console.error("Collect error:", error);
      res.status(500).json({ success: false, message: "Failed to record collection" });
    }
  }
);

// GET /api/operator/recycling - paid/completed requests for sorting
router.get("/recycling", async (req: Request, res: Response) => {
  try {
    const requests = await CollectionRequest.find({
      operatorId: req.user!.id,
      status: { $in: ["PAID", "COMPLETED"] },
    }).sort({ updatedAt: -1 });
    res.json({ success: true, data: requests });
  } catch (error) {
    console.error("Recycling queue error:", error);
    res.status(500).json({ success: false, message: "Failed to load recycling queue" });
  }
});

// PATCH /api/operator/requests/:id/recycle
router.patch(
  "/requests/:id/recycle",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { items } = req.body as {
        items: Array<{
          index: number;
          recyclableWeight: number;
          nonRecyclableWeight: number;
          recyclingCenterId?: string;
          processingNotes?: string;
        }>;
      };

      const doc = await CollectionRequest.findOne({
        _id: req.params.id,
        operatorId: req.user!.id,
      });
      if (!doc) {
        res.status(404).json({ success: false, message: "Assigned request not found" });
        return;
      }

      if (doc.paymentStatus !== "PAID" || !["PAID", "COMPLETED"].includes(doc.status)) {
        res.status(400).json({
          success: false,
          message: "Recycling can only be recorded after payment is verified.",
        });
        return;
      }

      const centers = await RecyclingCenter.find({ isActive: true });
      const centerMap = new Map(centers.map((c) => [c._id.toString(), c]));

      for (const entry of items) {
        const target = doc.items[entry.index];
        if (!target) continue;

        const rec = Number(entry.recyclableWeight);
        const nonRec = Number(entry.nonRecyclableWeight);
        if (
          !Number.isFinite(rec) ||
          !Number.isFinite(nonRec) ||
          rec < 0 ||
          nonRec < 0 ||
          Math.abs(rec + nonRec - target.actualWeight) > 0.01
        ) {
          res.status(400).json({
            success: false,
            message: `For ${target.categoryName}, Recyclable + Non-Recyclable (${rec + nonRec}) must equal Actual Weight (${target.actualWeight} kg).`,
          });
          return;
        }

        target.recyclableWeight = rec;
        target.nonRecyclableWeight = nonRec;
        target.processingNotes = entry.processingNotes || "";
        target.processingStatus = "PROCESSED";

        if (entry.recyclingCenterId && centerMap.has(entry.recyclingCenterId)) {
          const center = centerMap.get(entry.recyclingCenterId)!;
          target.recyclingCenterId = center._id;
          target.recyclingCenterName = center.name;
        }
      }

      await doc.save();
      res.json({ success: true, data: doc });
    } catch (error) {
      console.error("Recycle save error:", error);
      res.status(500).json({ success: false, message: "Failed to save recycling data" });
    }
  }
);

// PATCH /api/operator/requests/:id/complete
router.patch(
  "/requests/:id/complete",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const doc = await CollectionRequest.findOne({
        _id: req.params.id,
        operatorId: req.user!.id,
      });
      if (!doc) {
        res.status(404).json({ success: false, message: "Assigned request not found" });
        return;
      }

      if (doc.paymentStatus !== "PAID") {
        res.status(400).json({
          success: false,
          message: "Cannot complete an unpaid request.",
        });
        return;
      }

      const allProcessed = doc.items.every(
        (i: IRequestWasteItem) => i.processingStatus === "PROCESSED"
      );
      if (!allProcessed) {
        res.status(400).json({
          success: false,
          message: "Please process all waste categories before marking COMPLETED.",
        });
        return;
      }

      doc.status = "COMPLETED";
      doc.statusHistory.push({
        status: "COMPLETED",
        note: "All waste categories sorted and recycled",
        updatedBy: req.user!.name,
        timestamp: new Date(),
      });
      await doc.save();

      await createNotification({
        userId: doc.customerId,
        title: "Recycling Completed",
        message: `All waste from ${doc.requestNumber} has been sorted and processed. View your recycling summary!`,
        type: "RECYCLING_COMPLETED",
        link: `/dashboard/requests/${doc._id}`,
      });

      res.json({ success: true, data: doc });
    } catch (error) {
      console.error("Complete error:", error);
      res.status(500).json({ success: false, message: "Failed to complete request" });
    }
  }
);

export default router;
