import { Router, Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/auth";
import { WasteCategory } from "../models/WasteCategory";
import { ServiceArea } from "../models/ServiceArea";
import { RecyclingCenter } from "../models/RecyclingCenter";
import { CollectionRequest } from "../models/CollectionRequest";
import { PaymentTransaction } from "../models/PaymentTransaction";
import { createNotification } from "../utils/notify";

const router = Router();

router.use(authenticate, requireRole("admin"));

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// GET /api/admin/overview - KPIs & MongoDB Aggregation Charts
router.get("/overview", async (_req: Request, res: Response) => {
  try {
    const db = mongoose.connection.db!;
    const [
      totalCustomers,
      totalOperators,
      totalRequests,
      pendingRequests,
      scheduledPickups,
      completedRequests,
      wasteTotalsAgg,
      revenueAgg,
      monthlyRequestsAgg,
      monthlyRevenueAgg,
      wasteByCategoryAgg,
      statusDistributionAgg,
      areaWiseAgg,
      centerPerfAgg,
    ] = await Promise.all([
      db.collection("user").countDocuments({ role: "customer" }),
      db.collection("user").countDocuments({ role: "operator" }),
      CollectionRequest.countDocuments(),
      CollectionRequest.countDocuments({ status: "REQUESTED" }),
      CollectionRequest.countDocuments({ status: "SCHEDULED" }),
      CollectionRequest.countDocuments({ status: "COMPLETED" }),
      CollectionRequest.aggregate([
        { $unwind: "$items" },
        {
          $group: {
            _id: null,
            totalCollected: { $sum: "$items.actualWeight" },
            totalRecycled: { $sum: "$items.recyclableWeight" },
            totalNonRecycled: { $sum: "$items.nonRecyclableWeight" },
          },
        },
      ]),
      PaymentTransaction.aggregate([
        { $match: { status: "PAID" } },
        { $group: { _id: null, totalRevenue: { $sum: "$amount" } } },
      ]),
      CollectionRequest.aggregate([
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            requests: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ]),
      PaymentTransaction.aggregate([
        { $match: { status: "PAID" } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ]),
      CollectionRequest.aggregate([
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.categoryName",
            weight: { $sum: "$items.actualWeight" },
            recyclable: { $sum: "$items.recyclableWeight" },
          },
        },
        { $sort: { weight: -1 } },
      ]),
      CollectionRequest.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      CollectionRequest.aggregate([
        { $unwind: "$items" },
        {
          $group: {
            _id: "$areaName",
            requests: { $addToSet: "$_id" },
            collectedKg: { $sum: "$items.actualWeight" },
          },
        },
        {
          $project: {
            area: "$_id",
            requestCount: { $size: "$requests" },
            collectedKg: 1,
          },
        },
        { $sort: { requestCount: -1 } },
      ]),
      CollectionRequest.aggregate([
        { $unwind: "$items" },
        { $match: { "items.processingStatus": "PROCESSED" } },
        {
          $group: {
            _id: { $ifNull: ["$items.recyclingCenterName", "Direct Sorting"] },
            recycledKg: { $sum: "$items.recyclableWeight" },
            nonRecycledKg: { $sum: "$items.nonRecyclableWeight" },
          },
        },
      ]),
    ]);

    const wasteTotals = wasteTotalsAgg[0] || {
      totalCollected: 0,
      totalRecycled: 0,
      totalNonRecycled: 0,
    };

    res.json({
      success: true,
      data: {
        kpis: {
          totalCustomers,
          totalOperators,
          totalRequests,
          pendingRequests,
          scheduledPickups,
          completedRequests,
          totalWasteCollected: wasteTotals.totalCollected,
          totalRecycledWaste: wasteTotals.totalRecycled,
          totalNonRecycledWaste: wasteTotals.totalNonRecycled,
          totalRevenue: revenueAgg[0]?.totalRevenue || 0,
        },
        charts: {
          monthlyRequests: monthlyRequestsAgg.map((m) => ({
            month: m._id,
            requests: m.requests,
          })),
          monthlyRevenue: monthlyRevenueAgg.map((m) => ({
            month: m._id,
            revenue: m.revenue,
          })),
          wasteByCategory: wasteByCategoryAgg.map((w) => ({
            category: w._id,
            weight: w.weight,
            recyclable: w.recyclable,
          })),
          recycledVsNonRecycled: [
            { name: "Recycled (kg)", value: wasteTotals.totalRecycled },
            { name: "Non-Recycled (kg)", value: wasteTotals.totalNonRecycled },
          ],
          statusDistribution: statusDistributionAgg.map((s) => ({
            status: s._id,
            count: s.count,
          })),
          areaWiseStats: areaWiseAgg,
          recyclingCenterPerformance: centerPerfAgg.map((c) => ({
            center: c._id,
            recycledKg: c.recycledKg,
            nonRecycledKg: c.nonRecycledKg,
          })),
        },
      },
    });
  } catch (error) {
    console.error("Admin overview error:", error);
    res.status(500).json({ success: false, message: "Failed to load admin overview" });
  }
});

// ==================== WASTE CATEGORIES CRUD ====================
const categorySchema = z.object({
  name: z.string().min(2),
  description: z.string().min(5),
  image: z.string().url("Valid image URL is required"),
  examples: z.array(z.string()).optional().default([]),
  pricePerKg: z.number().min(0),
  isActive: z.boolean().optional().default(true),
});

router.get("/categories", async (_req: Request, res: Response) => {
  const categories = await WasteCategory.find().sort({ createdAt: -1 });
  res.json({ success: true, data: categories });
});

router.post("/categories", async (req: Request, res: Response): Promise<void> => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0].message });
    return;
  }
  const slug = slugify(parsed.data.name);
  const existing = await WasteCategory.findOne({ slug });
  if (existing) {
    res.status(409).json({ success: false, message: "Category already exists" });
    return;
  }
  const category = await WasteCategory.create({ ...parsed.data, slug });
  res.status(201).json({ success: true, data: category });
});

router.patch("/categories/:id", async (req: Request, res: Response): Promise<void> => {
  const parsed = categorySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0].message });
    return;
  }
  const updateData: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.name) updateData.slug = slugify(parsed.data.name);

  const category = await WasteCategory.findByIdAndUpdate(
    req.params.id,
    { $set: updateData },
    { new: true }
  );
  if (!category) {
    res.status(404).json({ success: false, message: "Category not found" });
    return;
  }
  res.json({ success: true, data: category });
});

router.delete("/categories/:id", async (req: Request, res: Response): Promise<void> => {
  const usedInRequests = await CollectionRequest.exists({
    "items.categoryId": req.params.id,
  });

  if (usedInRequests) {
    const deactivated = await WasteCategory.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: false } },
      { new: true }
    );
    res.json({
      success: true,
      message: "Category is used in existing requests, so it was deactivated instead.",
      data: deactivated,
    });
    return;
  }

  await WasteCategory.findByIdAndDelete(req.params.id);
  res.json({ success: true, message: "Category deleted permanently." });
});

// ==================== OPERATORS CRUD ====================
router.get("/operators", async (_req: Request, res: Response) => {
  const db = mongoose.connection.db!;
  const operators = await db
    .collection("user")
    .find({ role: "operator" })
    .sort({ createdAt: -1 })
    .toArray();

  const statsAgg = await CollectionRequest.aggregate([
    { $match: { operatorId: { $ne: null } } },
    {
      $group: {
        _id: "$operatorId",
        assignedCount: { $sum: 1 },
        completedCount: {
          $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] },
        },
      },
    },
  ]);
  const statsMap = new Map(statsAgg.map((s) => [s._id, s]));

  const data = operators.map((op) => {
    const id = op._id.toString();
    const stat = statsMap.get(id);
    return {
      _id: id,
      name: op.name,
      email: op.email,
      phone: op.phone || "",
      area: op.area || "",
      isActive: op.isActive !== false,
      assignedCount: stat?.assignedCount || 0,
      completedCount: stat?.completedCount || 0,
      createdAt: op.createdAt,
    };
  });

  res.json({ success: true, data });
});

router.patch("/operators/:id", async (req: Request, res: Response): Promise<void> => {
  const db = mongoose.connection.db!;
  const { name, phone, area, isActive } = req.body;
  const updateFields: Record<string, unknown> = {};
  if (typeof name === "string") updateFields.name = name;
  if (typeof phone === "string") updateFields.phone = phone;
  if (typeof area === "string") updateFields.area = area;
  if (typeof isActive === "boolean") updateFields.isActive = isActive;

  await db
    .collection("user")
    .updateOne(
      { _id: new mongoose.Types.ObjectId(req.params.id as string), role: "operator" },
      { $set: updateFields }
    );

  res.json({ success: true, message: "Operator updated" });
});

router.delete("/operators/:id", async (req: Request, res: Response): Promise<void> => {
  const db = mongoose.connection.db!;
  const opId = req.params.id as string;
  const hasRecords = await CollectionRequest.exists({ operatorId: opId });

  if (hasRecords) {
    await db
      .collection("user")
      .updateOne(
        { _id: new mongoose.Types.ObjectId(opId), role: "operator" },
        { $set: { isActive: false } }
      );
    res.json({
      success: true,
      message: "Operator has existing collection records, so account was deactivated.",
    });
    return;
  }

  await db
    .collection("user")
    .deleteOne({ _id: new mongoose.Types.ObjectId(opId), role: "operator" });
  await db.collection("account").deleteMany({ userId: new mongoose.Types.ObjectId(opId) });

  res.json({ success: true, message: "Operator deleted permanently." });
});

// ==================== SERVICE AREAS CRUD ====================
const areaSchema = z.object({
  name: z.string().min(2),
  city: z.string().min(2),
  description: z.string().min(3),
  isActive: z.boolean().optional().default(true),
});

router.get("/areas", async (_req: Request, res: Response) => {
  const areas = await ServiceArea.find().sort({ name: 1 });
  res.json({ success: true, data: areas });
});

router.post("/areas", async (req: Request, res: Response): Promise<void> => {
  const parsed = areaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0].message });
    return;
  }
  const area = await ServiceArea.create(parsed.data);
  res.status(201).json({ success: true, data: area });
});

router.patch("/areas/:id", async (req: Request, res: Response): Promise<void> => {
  const parsed = areaSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0].message });
    return;
  }
  const area = await ServiceArea.findByIdAndUpdate(
    req.params.id,
    { $set: parsed.data },
    { new: true }
  );
  if (!area) {
    res.status(404).json({ success: false, message: "Service area not found" });
    return;
  }
  res.json({ success: true, data: area });
});

router.delete("/areas/:id", async (req: Request, res: Response): Promise<void> => {
  const used = await CollectionRequest.exists({ serviceAreaId: req.params.id });
  if (used) {
    const area = await ServiceArea.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: false } },
      { new: true }
    );
    res.json({
      success: true,
      message: "Area has existing requests, so it was deactivated instead.",
      data: area,
    });
    return;
  }
  await ServiceArea.findByIdAndDelete(req.params.id);
  res.json({ success: true, message: "Service area deleted." });
});

// ==================== RECYCLING CENTERS ====================
router.get("/centers", async (_req: Request, res: Response) => {
  const centers = await RecyclingCenter.find().sort({ name: 1 });
  res.json({ success: true, data: centers });
});

router.post("/centers", async (req: Request, res: Response) => {
  const center = await RecyclingCenter.create(req.body);
  res.status(201).json({ success: true, data: center });
});

// ==================== COLLECTION REQUESTS MANAGEMENT ====================
router.get("/requests", async (req: Request, res: Response) => {
  try {
    const {
      search = "",
      status = "ALL",
      paymentStatus = "ALL",
      sort = "newest",
      page = "1",
      limit = "10",
    } = req.query as Record<string, string>;

    const query: Record<string, unknown> = {};
    if (search.trim()) {
      const rx = { $regex: search.trim(), $options: "i" };
      query.$or = [{ requestNumber: rx }, { customerName: rx }, { areaName: rx }];
    }
    if (status && status !== "ALL") query.status = status;
    if (paymentStatus && paymentStatus !== "ALL") query.paymentStatus = paymentStatus;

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
    console.error("Admin list requests error:", error);
    res.status(500).json({ success: false, message: "Failed to load requests" });
  }
});

router.patch(
  "/requests/:id/approve",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { operatorId } = req.body;
      if (!operatorId) {
        res.status(400).json({ success: false, message: "Please select an operator." });
        return;
      }

      const requestDoc = await CollectionRequest.findById(req.params.id);
      if (!requestDoc) {
        res.status(404).json({ success: false, message: "Request not found." });
        return;
      }

      if (!["REQUESTED", "APPROVED", "SCHEDULED"].includes(requestDoc.status)) {
        res.status(400).json({
          success: false,
          message: "Cannot assign or reassign operator after collection starts.",
        });
        return;
      }

      const db = mongoose.connection.db!;
      const operator = await db.collection("user").findOne({
        _id: new mongoose.Types.ObjectId(operatorId),
        role: "operator",
        isActive: { $ne: false },
      });

      if (!operator) {
        res.status(404).json({
          success: false,
          message: "Active operator not found.",
        });
        return;
      }

      const isReassign = Boolean(requestDoc.operatorId);
      requestDoc.operatorId = operator._id.toString();
      requestDoc.operatorName = operator.name;
      requestDoc.operatorPhone = operator.phone || "";
      if (requestDoc.status === "REQUESTED") {
        requestDoc.status = "APPROVED";
      }
      requestDoc.statusHistory.push({
        status: requestDoc.status,
        note: isReassign
          ? `Reassigned to operator ${operator.name}`
          : `Approved and assigned to operator ${operator.name}`,
        updatedBy: req.user!.name,
        timestamp: new Date(),
      });
      await requestDoc.save();

      await Promise.all([
        createNotification({
          userId: requestDoc.customerId,
          title: isReassign ? "Operator Updated" : "Pickup Request Approved",
          message: `Request ${requestDoc.requestNumber} is assigned to operator ${operator.name}.`,
          type: "REQUEST_APPROVED",
          link: `/dashboard/requests/${requestDoc._id}`,
        }),
        createNotification({
          userId: operator._id.toString(),
          title: "New Pickup Assigned",
          message: `You have been assigned request ${requestDoc.requestNumber} in ${requestDoc.areaName}.`,
          type: "REQUEST_APPROVED",
          link: `/operator/requests/${requestDoc._id}`,
        }),
      ]);

      res.json({ success: true, data: requestDoc });
    } catch (error) {
      console.error("Approve request error:", error);
      res.status(500).json({ success: false, message: "Failed to approve request" });
    }
  }
);

router.patch(
  "/requests/:id/reject",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { rejectionReason } = req.body;
      if (!rejectionReason || !String(rejectionReason).trim()) {
        res.status(400).json({
          success: false,
          message: "Rejection reason is required.",
        });
        return;
      }

      const requestDoc = await CollectionRequest.findById(req.params.id);
      if (!requestDoc) {
        res.status(404).json({ success: false, message: "Request not found." });
        return;
      }

      if (!["REQUESTED", "APPROVED", "SCHEDULED"].includes(requestDoc.status)) {
        res.status(400).json({
          success: false,
          message: "Cannot reject a request after collection has started.",
        });
        return;
      }

      requestDoc.status = "REJECTED";
      requestDoc.rejectionReason = String(rejectionReason).trim();
      requestDoc.statusHistory.push({
        status: "REJECTED",
        note: `Rejected: ${requestDoc.rejectionReason}`,
        updatedBy: req.user!.name,
        timestamp: new Date(),
      });
      await requestDoc.save();

      await createNotification({
        userId: requestDoc.customerId,
        title: "Pickup Request Rejected",
        message: `Request ${requestDoc.requestNumber} was rejected: ${requestDoc.rejectionReason}`,
        type: "REQUEST_REJECTED",
        link: `/dashboard/requests/${requestDoc._id}`,
      });

      res.json({ success: true, data: requestDoc });
    } catch (error) {
      console.error("Reject request error:", error);
      res.status(500).json({ success: false, message: "Failed to reject request" });
    }
  }
);

export default router;
