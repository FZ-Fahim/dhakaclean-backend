import { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import mongoose from "mongoose";
import { UserRole } from "../models/User";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

let jwksCache: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJWKS() {
  if (!jwksCache) {
    const authUrl = process.env.BETTER_AUTH_URL || "http://localhost:3000";
    jwksCache = createRemoteJWKSet(new URL(`${authUrl}/api/auth/jwks`));
  }
  return jwksCache;
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({
        success: false,
        message: "Authentication required. Missing Bearer token.",
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({
        success: false,
        message: "Authentication token is empty.",
      });
      return;
    }

    const { payload } = await jwtVerify(token, getJWKS(), {
      issuer: process.env.JWT_ISSUER || "http://localhost:3000",
      audience: process.env.JWT_AUDIENCE || "http://localhost:3000",
    });

    const userId = (payload.id as string) || payload.sub;
    const email = payload.email as string;

    if (!userId && !email) {
      res.status(401).json({
        success: false,
        message: "Invalid token payload.",
      });
      return;
    }

    // Fetch authoritative user record from Better Auth's `user` collection
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: "Database not connected." });
      return;
    }

    const userDoc = await db.collection("user").findOne(
      email
        ? { email: email.toLowerCase() }
        : { _id: new mongoose.Types.ObjectId(userId) }
    );

    if (!userDoc) {
      res.status(401).json({
        success: false,
        message: "User account no longer exists.",
      });
      return;
    }

    if (userDoc.isActive === false) {
      res.status(403).json({
        success: false,
        message: "Your account has been deactivated. Please contact admin.",
      });
      return;
    }

    req.user = {
      id: userDoc._id.toString(),
      email: userDoc.email,
      name: userDoc.name,
      role: (userDoc.role as UserRole) || "customer",
      isActive: userDoc.isActive !== false,
    };

    next();
  } catch (error) {
    console.error("JWT verification failed:", error);
    res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token.",
    });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${allowedRoles.join(" or ")}.`,
      });
      return;
    }

    next();
  };
}
