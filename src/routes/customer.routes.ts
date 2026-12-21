import { Router, Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/auth";
import { CollectionRequest } from "../models/CollectionRequest";
import { WasteCategory } from "../models/WasteCategory";
import { ServiceArea } from "../models/ServiceArea";
import { PaymentTransaction } from "../models/PaymentTransaction";
import { createNotification, notifyAdmins } from "../utils/notify";

const router = Router();

router.use(authenticate, requireRole("customer"));

// GET /api/customer/overview
router.get("/overview", async (req: Request, res: Response) => {
  try {
    const customerId = req.user!.id;

    const [
      totalRequests,
      pendingRequests,
      scheduledPickups,
      completedCollections,
      wasteAgg,
      paidAgg,
      recentRequests,
      statusAgg,
    ] = await Promise.all([
      CollectionRequest.countDocuments({ customerId }),
      CollectionRequest.countDocuments({
        customerId,
        status: { $in: ["REQUESTED", "APPROVED"] },
      }),
      CollectionRequest.countDocuments({ customerId, status: "SCHEDULED" }),
      CollectionRequest.countDocuments({ customerId, status: "COMPLETED" }),
      CollectionRequest.aggregate([
        { $match: { customerId } },
        { $unwind: "$items" },
        { $group: { _id: null, totalKg: { $sum: "$items.actualWeight" } } },
      ]),
      PaymentTransaction.aggregate([
        { $match: { customerId, status: "PAID" } },
        { $group: { _id: null, totalPaid: { $sum: "$amount" } } },
      ]),
      CollectionRequest.find({ customerId }).sort({ createdAt: -1 }).limit(5),
      CollectionRequest.aggregate([
        { $match: { customerId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    res.json({
      success: true,
      data: {
        stats: {
          totalRequests,
          pendingRequests,
          scheduledPickups,
          completedCollections,
          totalWasteCollected: wasteAgg[0]?.totalKg || 0,
          totalAmountPaid: paidAgg[0]?.totalPaid || 0,
        },
        recentRequests,
        statusOverview: statusAgg.map((s) => ({ status: s._id, count: s.count })),
      },
    });
  } catch (error) {
    console.error("Customer overview error:", error);
    res.status(500).json({ success: false, message: "Failed to load overview" });
  }
});

// POST /api/customer/requests - create collection request
const createRequestSchema = z.object({
  items: z
    .array(
      z.object({
        categoryId: z.string().min(1),
        estimatedWeight: z.number().min(0.5, "Minimum estimated weight is 0.5 kg"),
        description: z.string().optional(),
        wasteImage: z.string().optional(),
      })
    )
    .min(1, "Select at least one waste category"),
  serviceAreaId: z.string().min(1, "Please select a Dhaka service area"),
  pickupAddress: z.string().min(5, "Enter a complete Dhaka pickup address"),
  preferredDate: z.string().min(1, "Select a preferred pickup date"),
  preferredTimeSlot: z.string().min(1, "Select a preferred time slot"),
  instructions: z.string().optional(),
});

router.post("/requests", async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.error.errors[0].message });
      return;
    }

    const {
      items,
      serviceAreaId,
      pickupAddress,
      preferredDate,
      preferredTimeSlot,
      instructions,
    } = parsed.data;

    const area = await ServiceArea.findOne({ _id: serviceAreaId, isActive: true });
    if (!area) {
      res.status(400).json({
        success: false,
        message: "Selected service area is invalid or currently inactive.",
      });
      return;
    }

    const categoryIds = items.map((i) => i.categoryId);
    const dbCategories = await WasteCategory.find({
      _id: { $in: categoryIds },
      isActive: true,
    });
    const catMap = new Map(dbCategories.map((c) => [c._id.toString(), c]));

    const builtItems = [];
    let estimatedFee = 0;

    for (const item of items) {
      const cat = catMap.get(item.categoryId);
      if (!cat) {
        res.status(400).json({
          success: false,
          message: "One or more selected waste categories are inactive or invalid.",
        });
        return;
      }
      estimatedFee += item.estimatedWeight * cat.pricePerKg;
      builtItems.push({
        categoryId: cat._id,
        categoryName: cat.name,
        unitPrice: cat.pricePerKg,
        estimatedWeight: item.estimatedWeight,
        actualWeight: 0,
        description: item.description || "",
        wasteImage: item.wasteImage || "",
        recyclableWeight: 0,
        nonRecyclableWeight: 0,
        processingStatus: "PENDING" as const,
      });
    }

    const roundedEstimatedFee = Math.round(estimatedFee * 100) / 100;
    if (roundedEstimatedFee <= 75) {
      res.status(400).json({
        success: false,
        message:
          "Order total must be above ৳75. Please add more waste categories or increase estimated weight.",
      });
      return;
    }

    const db = mongoose.connection.db!;
    const userDoc = await db
      .collection("user")
      .findOne({ _id: new mongoose.Types.ObjectId(req.user!.id) });

    const requestNumber = `DHK-${new Date().getFullYear()}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

    const created = await CollectionRequest.create({
      requestNumber,
      customerId: req.user!.id,
      customerName: req.user!.name,
      customerEmail: req.user!.email,
      customerPhone: (userDoc?.phone as string) || "Not provided",
      items: builtItems,
      pickupAddress,
      serviceAreaId: area._id,
      areaName: area.name,
      city: area.city,
      preferredDate: new Date(preferredDate),
      preferredTimeSlot,
      instructions: instructions || "",
      estimatedFee: roundedEstimatedFee,
      finalFee: 0,
      status: "REQUESTED",
      paymentStatus: "UNPAID",
      statusHistory: [
        {
          status: "REQUESTED",
          note: "Customer submitted waste pickup request",
          updatedBy: req.user!.name,
          timestamp: new Date(),
        },
      ],
    });

    await notifyAdmins({
      title: "New Dhaka Pickup Request",
      message: `${req.user!.name} submitted request ${requestNumber} in ${area.name}.`,
      type: "REQUEST_CREATED",
      link: "/admin/requests",
    });

    res.status(201).json({ success: true, data: created });
  } catch (error) {
    console.error("Create request error:", error);
    res.status(500).json({ success: false, message: "Failed to submit pickup request" });
  }
});

// GET /api/customer/requests - list own requests with search, filter, sort, pagination
router.get("/requests", async (req: Request, res: Response) => {
  try {
    const customerId = req.user!.id;
    const {
      search = "",
      status = "",
      sort = "newest",
      page = "1",
      limit = "10",
    } = req.query as Record<string, string>;

    const query: Record<string, unknown> = { customerId };
    if (search.trim()) {
      query.requestNumber = { $regex: search.trim(), $options: "i" };
    }
    if (status && status !== "ALL") {
      query.status = status;
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
    const sortOrder = sort === "oldest" ? 1 : -1;

    const [requests, total] = await Promise.all([
      CollectionRequest.find(query)
        .sort({ createdAt: sortOrder })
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
    console.error("List customer requests error:", error);
    res.status(500).json({ success: false, message: "Failed to load requests" });
  }
});

// GET /api/customer/requests/:id - ownership-checked detail
router.get("/requests/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const doc = await CollectionRequest.findOne({
      _id: req.params.id,
      customerId: req.user!.id,
    });
    if (!doc) {
      res.status(404).json({ success: false, message: "Collection request not found" });
      return;
    }
    res.json({ success: true, data: doc });
  } catch (error) {
    console.error("Get customer request error:", error);
    res.status(500).json({ success: false, message: "Failed to load request details" });
  }
});

// PATCH /api/customer/requests/:id/cancel
router.patch(
  "/requests/:id/cancel",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const doc = await CollectionRequest.findOne({
        _id: req.params.id,
        customerId: req.user!.id,
      });
      if (!doc) {
        res.status(404).json({ success: false, message: "Collection request not found" });
        return;
      }

      if (!["REQUESTED", "APPROVED", "SCHEDULED"].includes(doc.status)) {
        res.status(400).json({
          success: false,
          message: "Cannot cancel a request after collection has started.",
        });
        return;
      }

      doc.status = "CANCELLED";
      doc.cancellationReason = req.body.reason || "Cancelled by customer";
      doc.statusHistory.push({
        status: "CANCELLED",
        note: doc.cancellationReason || "Cancelled by customer",
        updatedBy: req.user!.name,
        timestamp: new Date(),
      });
      await doc.save();

      if (doc.operatorId) {
        await createNotification({
          userId: doc.operatorId,
          title: "Pickup Cancelled",
          message: `Customer cancelled request ${doc.requestNumber}.`,
          type: "GENERAL",
          link: `/operator/requests/${doc._id}`,
        });
      }

      res.json({ success: true, data: doc });
    } catch (error) {
      console.error("Cancel request error:", error);
      res.status(500).json({ success: false, message: "Failed to cancel request" });
    }
  }
);

// GET /api/customer/payments
router.get("/payments", async (req: Request, res: Response) => {
  try {
    const transactions = await PaymentTransaction.find({
      customerId: req.user!.id,
    }).sort({ createdAt: -1 });
    res.json({ success: true, data: transactions });
  } catch (error) {
    console.error("Customer payments error:", error);
    res.status(500).json({ success: false, message: "Failed to load payment history" });
  }
});

// GET /api/customer/profile
router.get("/profile", async (req: Request, res: Response): Promise<void> => {
  const db = mongoose.connection.db!;
  const user = await db
    .collection("user")
    .findOne({ _id: new mongoose.Types.ObjectId(req.user!.id) });
  if (!user) {
    res.status(404).json({ success: false, message: "Profile not found" });
    return;
  }
  res.json({
    success: true,
    data: {
      name: user.name,
      email: user.email,
      phone: user.phone || "",
      address: user.address || "",
      area: user.area || "",
      image: user.image || "",
    },
  });
});

// PATCH /api/customer/profile
router.patch("/profile", async (req: Request, res: Response) => {
  const db = mongoose.connection.db!;
  const { name, phone, address, area, image } = req.body;
  const updateFields: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof name === "string" && name.trim()) updateFields.name = name.trim();
  if (typeof phone === "string") updateFields.phone = phone.trim();
  if (typeof address === "string") updateFields.address = address.trim();
  if (typeof area === "string") updateFields.area = area.trim();
  if (typeof image === "string") updateFields.image = image.trim();

  await db
    .collection("user")
    .updateOne(
      { _id: new mongoose.Types.ObjectId(req.user!.id) },
      { $set: updateFields }
    );

  res.json({ success: true, message: "Profile updated successfully" });
});

export default router;
