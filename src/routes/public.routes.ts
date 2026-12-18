import { Router, Request, Response } from "express";
import { WasteCategory } from "../models/WasteCategory";
import { ServiceArea } from "../models/ServiceArea";
import { RecyclingCenter } from "../models/RecyclingCenter";
import { CollectionRequest } from "../models/CollectionRequest";

const router = Router();

// GET /api/public/categories - active waste categories
router.get("/categories", async (_req: Request, res: Response) => {
  try {
    const categories = await WasteCategory.find({ isActive: true }).sort({
      createdAt: 1,
    });
    res.json({ success: true, data: categories });
  } catch (error) {
    console.error("Error fetching public categories:", error);
    res.status(500).json({ success: false, message: "Failed to load categories" });
  }
});

// GET /api/public/areas - active Dhaka service areas
router.get("/areas", async (_req: Request, res: Response) => {
  try {
    const areas = await ServiceArea.find({ isActive: true }).sort({ name: 1 });
    res.json({ success: true, data: areas });
  } catch (error) {
    console.error("Error fetching public areas:", error);
    res.status(500).json({ success: false, message: "Failed to load service areas" });
  }
});

// GET /api/public/centers - active Dhaka recycling centers
router.get("/centers", async (_req: Request, res: Response) => {
  try {
    const centers = await RecyclingCenter.find({ isActive: true }).sort({ name: 1 });
    res.json({ success: true, data: centers });
  } catch (error) {
    console.error("Error fetching recycling centers:", error);
    res.status(500).json({ success: false, message: "Failed to load recycling centers" });
  }
});

// GET /api/public/stats - aggregate public impact metrics
router.get("/stats", async (_req: Request, res: Response) => {
  try {
    const [areasCount, categoriesCount, completedStats] = await Promise.all([
      ServiceArea.countDocuments({ isActive: true }),
      WasteCategory.countDocuments({ isActive: true }),
      CollectionRequest.aggregate([
        { $match: { status: "COMPLETED" } },
        { $unwind: "$items" },
        {
          $group: {
            _id: null,
            totalCollectedKg: { $sum: "$items.actualWeight" },
            totalRecycledKg: { $sum: "$items.recyclableWeight" },
          },
        },
      ]),
    ]);

    const totals = completedStats[0] || {
      totalCollectedKg: 0,
      totalRecycledKg: 0,
    };

    res.json({
      success: true,
      data: {
        activeAreas: areasCount,
        activeCategories: categoriesCount,
        totalCollectedKg: totals.totalCollectedKg,
        totalRecycledKg: totals.totalRecycledKg,
      },
    });
  } catch (error) {
    console.error("Error fetching public stats:", error);
    res.status(500).json({ success: false, message: "Failed to load impact stats" });
  }
});

export default router;
