import { Router, Request, Response } from "express";
import Stripe from "stripe";
import { authenticate, requireRole } from "../middleware/auth";
import { CollectionRequest } from "../models/CollectionRequest";
import { PaymentTransaction } from "../models/PaymentTransaction";
import { createNotification } from "../utils/notify";

const router = Router();

function getStripeClient(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) return null;
  return new Stripe(secretKey);
}

function getBackendUrl(): string {
  if (process.env.BACKEND_URL) {
    return process.env.BACKEND_URL.replace(/\/+$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`.replace(/\/+$/, "");
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`.replace(/\/+$/, "");
  }
  return "http://localhost:5000";
}

function getFrontendUrl(): string {
  return (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");
}

// POST /api/payments/init - create Stripe Checkout session
router.post(
  "/init",
  authenticate,
  requireRole("customer"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { requestId } = req.body;
      if (!requestId) {
        res.status(400).json({ success: false, message: "requestId is required" });
        return;
      }

      const collectionReq = await CollectionRequest.findOne({
        _id: requestId,
        customerId: req.user!.id,
      });

      if (!collectionReq) {
        res.status(404).json({ success: false, message: "Collection request not found" });
        return;
      }

      if (collectionReq.paymentStatus === "PAID" || collectionReq.status === "PAID") {
        res.status(400).json({
          success: false,
          message: "This collection request has already been paid.",
        });
        return;
      }

      if (collectionReq.status !== "AWAITING_PAYMENT" || collectionReq.finalFee <= 0) {
        res.status(400).json({
          success: false,
          message: "Final fee is not ready for payment yet.",
        });
        return;
      }

      const existingPaid = await PaymentTransaction.findOne({
        requestId: collectionReq._id,
        status: "PAID",
      });
      if (existingPaid) {
        res.status(400).json({
          success: false,
          message: "A verified payment already exists for this request.",
        });
        return;
      }

      const stripe = getStripeClient();
      if (!stripe) {
        res.status(500).json({
          success: false,
          message: "Stripe credentials are not configured on the server.",
        });
        return;
      }

      const MIN_STRIPE_AMOUNT_BDT = 75;
      const payableAmount = Math.max(
        Math.round(collectionReq.finalFee * 100) / 100,
        MIN_STRIPE_AMOUNT_BDT
      );
      const tranId = `DHKPAY-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const backendUrl = getBackendUrl();

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: collectionReq.customerEmail,
        line_items: [
          {
            price_data: {
              currency: "bdt",
              product_data: {
                name: `Waste Collection ${collectionReq.requestNumber}`,
                description:
                  payableAmount > collectionReq.finalFee
                    ? `Pickup at ${collectionReq.pickupAddress} (minimum ৳${MIN_STRIPE_AMOUNT_BDT} checkout fee applied)`
                    : `Pickup at ${collectionReq.pickupAddress}`,
              },
              unit_amount: Math.round(payableAmount * 100),
            },
            quantity: 1,
          },
        ],
        metadata: {
          tranId,
          requestId: collectionReq._id.toString(),
          requestNumber: collectionReq.requestNumber,
          customerId: req.user!.id,
        },
        success_url: `${backendUrl}/api/payments/stripe/success?session_id={CHECKOUT_SESSION_ID}&tran_id=${encodeURIComponent(
          tranId
        )}`,
        cancel_url: `${backendUrl}/api/payments/stripe/cancel?tran_id=${encodeURIComponent(
          tranId
        )}`,
      });

      if (!session.url) {
        res.status(502).json({
          success: false,
          message: "Failed to create Stripe Checkout session URL.",
        });
        return;
      }

      await PaymentTransaction.create({
        requestId: collectionReq._id,
        requestNumber: collectionReq.requestNumber,
        customerId: req.user!.id,
        transactionId: tranId,
        valId: session.id,
        amount: payableAmount,
        currency: "BDT",
        paymentMethod: "Stripe",
        status: "PENDING",
      });

      collectionReq.paymentStatus = "PENDING";
      await collectionReq.save();

      res.json({
        success: true,
        data: {
          gatewayUrl: session.url,
          transactionId: tranId,
        },
      });
    } catch (error) {
      console.error("Stripe init error:", error);
      const errMsg =
        error instanceof Error ? error.message : "Failed to start payment";
      res.status(500).json({
        success: false,
        message: `Failed to start payment: ${errMsg}`,
      });
    }
  }
);

// GET /api/payments/stripe/success - server-side verification
router.get("/stripe/success", async (req: Request, res: Response): Promise<void> => {
  const frontendUrl = getFrontendUrl();
  try {
    const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
    const tranId = typeof req.query.tran_id === "string" ? req.query.tran_id : "";

    if (!sessionId || !tranId) {
      res.redirect(`${frontendUrl}/dashboard/payments/result?status=failed`);
      return;
    }

    const tx = await PaymentTransaction.findOne({ transactionId: tranId });
    if (!tx) {
      res.redirect(`${frontendUrl}/dashboard/payments/result?status=failed`);
      return;
    }

    // Idempotency: prevent duplicate processing
    if (tx.status === "PAID") {
      res.redirect(
        `${frontendUrl}/dashboard/payments/result?status=success&tran_id=${encodeURIComponent(
          tranId
        )}&requestId=${tx.requestId}`
      );
      return;
    }

    const stripe = getStripeClient();
    if (!stripe) {
      res.redirect(
        `${frontendUrl}/dashboard/payments/result?status=failed&tran_id=${encodeURIComponent(
          tranId
        )}&requestId=${tx.requestId}`
      );
      return;
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const expectedPaisa = Math.round(tx.amount * 100);
    const isValid =
      session.payment_status === "paid" &&
      session.metadata?.tranId === tranId &&
      Math.abs((session.amount_total ?? 0) - expectedPaisa) < 50;

    if (!isValid) {
      tx.status = "FAILED";
      tx.gatewayResponse = session as unknown as Record<string, unknown>;
      await tx.save();

      await CollectionRequest.findByIdAndUpdate(tx.requestId, {
        $set: { paymentStatus: "FAILED" },
      });

      res.redirect(
        `${frontendUrl}/dashboard/payments/result?status=failed&tran_id=${encodeURIComponent(
          tranId
        )}&requestId=${tx.requestId}`
      );
      return;
    }

    tx.status = "PAID";
    tx.valId = session.id;
    tx.bankTranId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id;
    tx.paymentMethod = "Stripe";
    tx.gatewayResponse = session as unknown as Record<string, unknown>;
    tx.verifiedAt = new Date();
    await tx.save();

    const collectionReq = await CollectionRequest.findById(tx.requestId);
    if (collectionReq) {
      collectionReq.paymentStatus = "PAID";
      collectionReq.status = "PAID";
      collectionReq.statusHistory.push({
        status: "PAID",
        note: `Payment verified via Stripe (${tx.transactionId})`,
        updatedBy: "Stripe",
        timestamp: new Date(),
      });
      await collectionReq.save();

      await createNotification({
        userId: collectionReq.customerId,
        title: "Payment Confirmed",
        message: `Payment of ৳${tx.amount} for ${collectionReq.requestNumber} was verified.`,
        type: "PAYMENT_COMPLETED",
        link: `/dashboard/requests/${collectionReq._id}`,
      });

      if (collectionReq.operatorId) {
        await createNotification({
          userId: collectionReq.operatorId,
          title: "Payment Received — Ready for Recycling",
          message: `Customer paid for ${collectionReq.requestNumber}. You can now record sorting & recycling.`,
          type: "PAYMENT_COMPLETED",
          link: `/operator/recycling`,
        });
      }
    }

    res.redirect(
      `${frontendUrl}/dashboard/payments/result?status=success&tran_id=${encodeURIComponent(
        tranId
      )}&requestId=${tx.requestId}`
    );
  } catch (error) {
    console.error("Stripe success verification error:", error);
    res.redirect(`${frontendUrl}/dashboard/payments/result?status=failed`);
  }
});

// GET /api/payments/stripe/cancel
router.get("/stripe/cancel", async (req: Request, res: Response): Promise<void> => {
  const frontendUrl = getFrontendUrl();
  const tranId = typeof req.query.tran_id === "string" ? req.query.tran_id : "";
  let requestId = "";

  if (tranId) {
    const tx = await PaymentTransaction.findOneAndUpdate(
      { transactionId: tranId, status: "PENDING" },
      { $set: { status: "CANCELLED" } },
      { new: true }
    );
    if (tx) {
      requestId = tx.requestId.toString();
      await CollectionRequest.findOneAndUpdate(
        { _id: tx.requestId, paymentStatus: { $ne: "PAID" } },
        { $set: { paymentStatus: "FAILED" } }
      );
    }
  }

  res.redirect(
    `${frontendUrl}/dashboard/payments/result?status=cancelled&tran_id=${encodeURIComponent(
      tranId
    )}&requestId=${requestId}`
  );
});

export default router;
