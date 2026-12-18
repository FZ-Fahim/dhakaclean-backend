import mongoose, { Schema, Document } from "mongoose";

export interface IServiceArea extends Document {
  name: string;
  city: string;
  description: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceAreaSchema = new Schema<IServiceArea>(
  {
    name: { type: String, required: true, trim: true, unique: true },
    city: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const ServiceArea =
  mongoose.models.ServiceArea ||
  mongoose.model<IServiceArea>("ServiceArea", ServiceAreaSchema);
