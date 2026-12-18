import mongoose from "mongoose";
import { Notification, INotification } from "../models/Notification";

export async function createNotification(payload: {
  userId: string;
  title: string;
  message: string;
  type: INotification["type"];
  link?: string;
}): Promise<void> {
  try {
    await Notification.create(payload);
  } catch (error) {
    console.error("Failed to create notification:", error);
  }
}

export async function notifyAdmins(payload: {
  title: string;
  message: string;
  type: INotification["type"];
  link?: string;
}): Promise<void> {
  try {
    const db = mongoose.connection.db;
    if (!db) return;
    const admins = await db
      .collection("user")
      .find({ role: "admin", isActive: { $ne: false } })
      .project({ _id: 1 })
      .toArray();

    await Promise.all(
      admins.map((admin) =>
        Notification.create({
          userId: admin._id.toString(),
          ...payload,
        })
      )
    );
  } catch (error) {
    console.error("Failed to notify admins:", error);
  }
}
