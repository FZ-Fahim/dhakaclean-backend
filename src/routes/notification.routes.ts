import { Router, Request, Response } from "express";
import { authenticate } from "../middleware/auth";
import { Notification } from "../models/Notification";

const router = Router();

router.use(authenticate);

// GET /api/notifications - get current user's notifications
router.get("/", async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(30),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    res.json({
      success: true,
      data: { notifications, unreadCount },
    });
  } catch (error) {
    console.error("Fetch notifications error:", error);
    res.status(500).json({ success: false, message: "Failed to load notifications" });
  }
});

// PATCH /api/notifications/read-all
router.patch("/read-all", async (req: Request, res: Response) => {
  try {
    await Notification.updateMany(
      { userId: req.user!.id, isRead: false },
      { $set: { isRead: true } }
    );
    res.json({ success: true, message: "All notifications marked as read" });
  } catch (error) {
    console.error("Mark all read error:", error);
    res.status(500).json({ success: false, message: "Failed to update notifications" });
  }
});

// PATCH /api/notifications/:id/read
router.patch("/:id/read", async (req: Request, res: Response): Promise<void> => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id },
      { $set: { isRead: true } },
      { new: true }
    );
    if (!notification) {
      res.status(404).json({ success: false, message: "Notification not found" });
      return;
    }
    res.json({ success: true, data: notification });
  } catch (error) {
    console.error("Mark read error:", error);
    res.status(500).json({ success: false, message: "Failed to update notification" });
  }
});

export default router;
