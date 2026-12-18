import mongoose, { Schema, Document, Types } from "mongoose";

export type RequestStatus =
  | "REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "SCHEDULED"
  | "COLLECTED"
  | "AWAITING_PAYMENT"
  | "PAID"
  | "COMPLETED"
  | "CANCELLED";

export type PaymentStatus = "UNPAID" | "PENDING" | "PAID" | "FAILED";

export type ProcessingStatus = "PENDING" | "PROCESSED";

export interface IRequestWasteItem {
  categoryId: Types.ObjectId;
  categoryName: string;
  unitPrice: number;
  estimatedWeight: number;
  actualWeight: number;
  description?: string;
  wasteImage?: string;
  recyclableWeight: number;
  nonRecyclableWeight: number;
  recyclingCenterId?: Types.ObjectId;
  recyclingCenterName?: string;
  processingNotes?: string;
  processingStatus: ProcessingStatus;
}

export interface IStatusHistoryEntry {
  status: RequestStatus;
  note: string;
  updatedBy: string;
  timestamp: Date;
}

export interface ICollectionRequest extends Document {
  requestNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  operatorId?: string;
  operatorName?: string;
  operatorPhone?: string;
  items: IRequestWasteItem[];
  pickupAddress: string;
  serviceAreaId: Types.ObjectId;
  areaName: string;
  city: string;
  preferredDate: Date;
  preferredTimeSlot: string;
  instructions?: string;
  confirmedDate?: Date;
  confirmedTimeSlot?: string;
  collectionDate?: Date;
  collectionProofImage?: string;
  collectionNotes?: string;
  estimatedFee: number;
  finalFee: number;
  status: RequestStatus;
  paymentStatus: PaymentStatus;
  rejectionReason?: string;
  cancellationReason?: string;
  statusHistory: IStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const RequestWasteItemSchema = new Schema<IRequestWasteItem>(
  {
    categoryId: { type: Schema.Types.ObjectId, ref: "WasteCategory", required: true },
    categoryName: { type: String, required: true },
    unitPrice: { type: Number, required: true, min: 0 },
    estimatedWeight: { type: Number, required: true, min: 0.1 },
    actualWeight: { type: Number, default: 0, min: 0 },
    description: { type: String, trim: true },
    wasteImage: { type: String },
    recyclableWeight: { type: Number, default: 0, min: 0 },
    nonRecyclableWeight: { type: Number, default: 0, min: 0 },
    recyclingCenterId: { type: Schema.Types.ObjectId, ref: "RecyclingCenter" },
    recyclingCenterName: { type: String },
    processingNotes: { type: String, trim: true },
    processingStatus: {
      type: String,
      enum: ["PENDING", "PROCESSED"],
      default: "PENDING",
    },
  },
  { _id: true }
);

const StatusHistorySchema = new Schema<IStatusHistoryEntry>(
  {
    status: { type: String, required: true },
    note: { type: String, required: true },
    updatedBy: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CollectionRequestSchema = new Schema<ICollectionRequest>(
  {
    requestNumber: { type: String, required: true, unique: true, index: true },
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true },
    customerEmail: { type: String, required: true },
    customerPhone: { type: String, required: true },
    operatorId: { type: String, index: true },
    operatorName: { type: String },
    operatorPhone: { type: String },
    items: { type: [RequestWasteItemSchema], required: true },
    pickupAddress: { type: String, required: true, trim: true },
    serviceAreaId: { type: Schema.Types.ObjectId, ref: "ServiceArea", required: true },
    areaName: { type: String, required: true },
    city: { type: String, required: true },
    preferredDate: { type: Date, required: true },
    preferredTimeSlot: { type: String, required: true },
    instructions: { type: String, trim: true },
    confirmedDate: { type: Date },
    confirmedTimeSlot: { type: String },
    collectionDate: { type: Date },
    collectionProofImage: { type: String },
    collectionNotes: { type: String, trim: true },
    estimatedFee: { type: Number, required: true, min: 0 },
    finalFee: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: [
        "REQUESTED",
        "APPROVED",
        "REJECTED",
        "SCHEDULED",
        "COLLECTED",
        "AWAITING_PAYMENT",
        "PAID",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "REQUESTED",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ["UNPAID", "PENDING", "PAID", "FAILED"],
      default: "UNPAID",
      index: true,
    },
    rejectionReason: { type: String, trim: true },
    cancellationReason: { type: String, trim: true },
    statusHistory: { type: [StatusHistorySchema], default: [] },
  },
  { timestamps: true }
);

export const CollectionRequest =
  mongoose.models.CollectionRequest ||
  mongoose.model<ICollectionRequest>("CollectionRequest", CollectionRequestSchema);
