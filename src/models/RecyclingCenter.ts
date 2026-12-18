import mongoose, { Schema, Document } from "mongoose";

export interface IRecyclingCenter extends Document {
  name: string;
  area: string;
  address: string;
  contactPhone?: string;
  acceptedTypes: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const RecyclingCenterSchema = new Schema<IRecyclingCenter>(
  {
    name: { type: String, required: true, trim: true, unique: true },
    area: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    contactPhone: { type: String, trim: true },
    acceptedTypes: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const RecyclingCenter =
  mongoose.models.RecyclingCenter ||
  mongoose.model<IRecyclingCenter>("RecyclingCenter", RecyclingCenterSchema);
