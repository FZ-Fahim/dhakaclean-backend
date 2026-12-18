import mongoose, { Schema, Document } from "mongoose";

export interface INotification extends Document {
  userId: string;
  title: string;
  message: string;
  type:
    | "REQUEST_CREATED"
    | "REQUEST_APPROVED"
    | "REQUEST_REJECTED"
    | "PICKUP_SCHEDULED"
    | "WASTE_COLLECTED"
    | "PAYMENT_REQUIRED"
    | "PAYMENT_COMPLETED"
    | "RECYCLING_COMPLETED"
    | "GENERAL";
  link?: string;
  isRead: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    type: {
      type: String,
      enum: [
        "REQUEST_CREATED",
        "REQUEST_APPROVED",
        "REQUEST_REJECTED",
        "PICKUP_SCHEDULED",
        "WASTE_COLLECTED",
        "PAYMENT_REQUIRED",
        "PAYMENT_COMPLETED",
        "RECYCLING_COMPLETED",
        "GENERAL",
      ],
      default: "GENERAL",
    },
    link: { type: String },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const Notification =
  mongoose.models.Notification ||
  mongoose.model<INotification>("Notification", NotificationSchema);
