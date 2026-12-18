import mongoose, { Schema, Document, Types } from "mongoose";

export type TransactionStatus = "PENDING" | "PAID" | "FAILED" | "CANCELLED";

export interface IPaymentTransaction extends Document {
  requestId: Types.ObjectId;
  requestNumber: string;
  customerId: string;
  transactionId: string;
  valId?: string;
  bankTranId?: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  status: TransactionStatus;
  gatewayResponse?: Record<string, unknown>;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentTransactionSchema = new Schema<IPaymentTransaction>(
  {
    requestId: {
      type: Schema.Types.ObjectId,
      ref: "CollectionRequest",
      required: true,
      index: true,
    },
    requestNumber: { type: String, required: true },
    customerId: { type: String, required: true, index: true },
    transactionId: { type: String, required: true, unique: true },
    valId: { type: String },
    bankTranId: { type: String },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT" },
    paymentMethod: { type: String, default: "SSLCommerz" },
    status: {
      type: String,
      enum: ["PENDING", "PAID", "FAILED", "CANCELLED"],
      default: "PENDING",
      index: true,
    },
    gatewayResponse: { type: Schema.Types.Mixed },
    verifiedAt: { type: Date },
  },
  { timestamps: true }
);

// Prevent multiple PAID transactions for the same collection request
PaymentTransactionSchema.index(
  { requestId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: "PAID" } }
);

export const PaymentTransaction =
  mongoose.models.PaymentTransaction ||
  mongoose.model<IPaymentTransaction>("PaymentTransaction", PaymentTransactionSchema);
