import mongoose, { Schema, Document } from "mongoose";

export type UserRole = "customer" | "operator" | "admin";

export interface IUser extends Document {
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string;
  role: UserRole;
  phone?: string;
  address?: string;
  area?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    emailVerified: { type: Boolean, default: false },
    image: { type: String },
    role: {
      type: String,
      enum: ["customer", "operator", "admin"],
      default: "customer",
    },
    phone: { type: String, trim: true },
    address: { type: String, trim: true },
    area: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    collection: "user",
  }
);

export const User = mongoose.models.User || mongoose.model<IUser>("User", UserSchema);
