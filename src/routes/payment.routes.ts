import { Router, Request, Response } from "express";
import https from "https";
import axios from "axios";
import { authenticate, requireRole } from "../middleware/auth";
import { CollectionRequest } from "../models/CollectionRequest";
import { PaymentTransaction } from "../models/PaymentTransaction";
import { createNotification } from "../utils/notify";

const router = Router();
const ipv4Agent = new https.Agent({ family: 4 });
const RETRYABLE_NETWORK_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNABORTED",
  "EAI_AGAIN",
]);

function getSSLBaseUrl(): string {
  const customBase = process.env.SSLCOMMERZ_BASE_URL?.trim();
  if (customBase) {
    return customBase.replace(/\/+$/, "");
  }
  return process.env.SSLCOMMERZ_IS_LIVE === "true"
    ? "https://securepay.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";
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

async function withGatewayRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const code = axios.isAxiosError(error) ? error.code : undefined;
      if (attempt === maxAttempts || !code || !RETRYABLE_NETWORK_CODES.has(code)) {
        throw error;
      }
    }
  }
  throw lastError;
}

// POST /api/payments/init - create SSLCommerz session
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

      const storeId = process.env.SSLCOMMERZ_STORE_ID;
      const storePasswd = process.env.SSLCOMMERZ_STORE_PASSWORD;
      if (!storeId || !storePasswd) {
        res.status(500).json({
          success: false,
          message: "SSLCommerz credentials are not configured on the server.",
        });
        return;
      }

      const tranId = `DHKPAY-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const backendUrl = getBackendUrl();

      const params = new URLSearchParams({
        store_id: storeId,
        store_passwd: storePasswd,
        total_amount: String(collectionReq.finalFee),
        currency: "BDT",
        tran_id: tranId,
        success_url: `${backendUrl}/api/payments/ssl/success`,
        fail_url: `${backendUrl}/api/payments/ssl/fail`,
        cancel_url: `${backendUrl}/api/payments/ssl/cancel`,
        ipn_url: `${backendUrl}/api/payments/ssl/ipn`,
        shipping_method: "NO",
        product_name: `Waste Collection ${collectionReq.requestNumber}`,
        product_category: "Waste Management",
        product_profile: "general",
        cus_name: collectionReq.customerName,
        cus_email: collectionReq.customerEmail,
        cus_add1: collectionReq.pickupAddress,
        cus_city: collectionReq.areaName || "Dhaka",
        cus_country: "Bangladesh",
        cus_phone: collectionReq.customerPhone || "+8801700000000",
      });

      const sslRes = await withGatewayRetry(() =>
        axios.post(
          `${getSSLBaseUrl()}/gwprocess/v4/api.php`,
          params.toString(),
          {
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            httpsAgent: ipv4Agent,
            timeout: 12000,
          }
        )
      );

      if (sslRes.data?.status !== "SUCCESS" || !sslRes.data?.GatewayPageURL) {
        res.status(502).json({
          success: false,
          message:
            sslRes.data?.failedreason || "Failed to initialize SSLCommerz session.",
        });
        return;
      }

      await PaymentTransaction.create({
        requestId: collectionReq._id,
        requestNumber: collectionReq.requestNumber,
        customerId: req.user!.id,
        transactionId: tranId,
        amount: collectionReq.finalFee,
        currency: "BDT",
        paymentMethod: "SSLCommerz",
        status: "PENDING",
      });

      collectionReq.paymentStatus = "PENDING";
      await collectionReq.save();

      res.json({
        success: true,
        data: {
          gatewayUrl: sslRes.data.GatewayPageURL,
          transactionId: tranId,
        },
      });
    } catch (error) {
      const isTimeout =
        axios.isAxiosError(error) &&
        (error.code === "ETIMEDOUT" || error.code === "ECONNABORTED");
      console.error("SSLCommerz init error:", {
        region: process.env.VERCEL_REGION || "local",
        code: axios.isAxiosError(error) ? error.code : undefined,
        message: error instanceof Error ? error.message : String(error),
      });
      const errMsg =
        axios.isAxiosError(error)
          ? error.response?.data?.failedreason ||
            error.response?.statusText ||
            error.message
          : error instanceof Error
          ? error.message
          : "Failed to start payment";
      res.status(isTimeout ? 504 : 500).json({
        success: false,
        message: isTimeout
          ? `Payment gateway connection timed out (${errMsg}).`
          : `Failed to start payment: ${errMsg}`,
      });
    }
  }
);

async function verifyWithSSLCommerz(valId: string) {
  const storeId = process.env.SSLCOMMERZ_STORE_ID || "";
  const storePasswd = process.env.SSLCOMMERZ_STORE_PASSWORD || "";
  const url = `${getSSLBaseUrl()}/validator/api/validationserverAPI.php?val_id=${encodeURIComponent(
    valId
  )}&store_id=${encodeURIComponent(storeId)}&store_passwd=${encodeURIComponent(
    storePasswd
  )}&format=json`;

  const response = await withGatewayRetry(() =>
    axios.get(url, {
      httpsAgent: ipv4Agent,
      timeout: 12000,
    })
  );
  return response.data;
}

// POST /api/payments/ssl/success - server-side verification
router.post("/ssl/success", async (req: Request, res: Response): Promise<void> => {
  const frontendUrl = (
    process.env.FRONTEND_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");
  try {
    const { tran_id, val_id, card_type, bank_tran_id } = req.body;
    if (!tran_id || !val_id) {
      res.redirect(`${frontendUrl}/dashboard/payments/result?status=failed`);
      return;
    }

    const tx = await PaymentTransaction.findOne({ transactionId: tran_id });
    if (!tx) {
      res.redirect(`${frontendUrl}/dashboard/payments/result?status=failed`);
      return;
    }

    // Idempotency: prevent duplicate processing
    if (tx.status === "PAID") {
      res.redirect(
        `${frontendUrl}/dashboard/payments/result?status=success&tran_id=${tran_id}&requestId=${tx.requestId}`
      );
      return;
    }

    const valData = await verifyWithSSLCommerz(val_id);
    const isValid =
      (valData.status === "VALID" || valData.status === "VALIDATED") &&
      valData.tran_id === tran_id &&
      Math.abs(Number(valData.amount) - tx.amount) < 0.5;

    if (!isValid) {
      tx.status = "FAILED";
      tx.gatewayResponse = valData;
      await tx.save();

      await CollectionRequest.findByIdAndUpdate(tx.requestId, {
        $set: { paymentStatus: "FAILED" },
      });

      res.redirect(
        `${frontendUrl}/dashboard/payments/result?status=failed&tran_id=${tran_id}&requestId=${tx.requestId}`
      );
      return;
    }

    // Mark transaction PAID
    tx.status = "PAID";
    tx.valId = val_id;
    tx.bankTranId = bank_tran_id || valData.bank_tran_id;
    tx.paymentMethod = card_type || valData.card_type || "SSLCommerz";
    tx.gatewayResponse = valData;
    tx.verifiedAt = new Date();
    await tx.save();

    const collectionReq = await CollectionRequest.findById(tx.requestId);
    if (collectionReq) {
      collectionReq.paymentStatus = "PAID";
      collectionReq.status = "PAID";
      collectionReq.statusHistory.push({
        status: "PAID",
        note: `Payment verified via SSLCommerz (${tx.transactionId})`,
        updatedBy: "SSLCommerz",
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
      `${frontendUrl}/dashboard/payments/result?status=success&tran_id=${tran_id}&requestId=${tx.requestId}`
    );
  } catch (error) {
    console.error("SSLCommerz success verification error:", error);
    res.redirect(`${frontendUrl}/dashboard/payments/result?status=failed`);
  }
});

// POST /api/payments/ssl/fail
router.post("/ssl/fail", async (req: Request, res: Response) => {
  const frontendUrl = (
    process.env.FRONTEND_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");
  const { tran_id } = req.body;
  let requestId = "";
  if (tran_id) {
    const tx = await PaymentTransaction.findOneAndUpdate(
      { transactionId: tran_id, status: "PENDING" },
      { $set: { status: "FAILED", gatewayResponse: req.body } },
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
    `${frontendUrl}/dashboard/payments/result?status=failed&tran_id=${
      tran_id || ""
    }&requestId=${requestId}`
  );
});

// POST /api/payments/ssl/cancel
router.post("/ssl/cancel", async (req: Request, res: Response) => {
  const frontendUrl = (
    process.env.FRONTEND_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");
  const { tran_id } = req.body;
  let requestId = "";
  if (tran_id) {
    const tx = await PaymentTransaction.findOneAndUpdate(
      { transactionId: tran_id, status: "PENDING" },
      { $set: { status: "CANCELLED", gatewayResponse: req.body } },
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
    `${frontendUrl}/dashboard/payments/result?status=cancelled&tran_id=${
      tran_id || ""
    }&requestId=${requestId}`
  );
});

// POST /api/payments/ssl/ipn
router.post("/ssl/ipn", async (req: Request, res: Response): Promise<void> => {
  try {
    const { tran_id, val_id } = req.body;
    if (!tran_id || !val_id) {
      res.status(400).json({ success: false });
      return;
    }
    const tx = await PaymentTransaction.findOne({ transactionId: tran_id });
    if (!tx || tx.status === "PAID") {
      res.json({ success: true });
      return;
    }
    const valData = await verifyWithSSLCommerz(val_id);
    if (
      (valData.status === "VALID" || valData.status === "VALIDATED") &&
      Math.abs(Number(valData.amount) - tx.amount) < 0.5
    ) {
      tx.status = "PAID";
      tx.valId = val_id;
      tx.verifiedAt = new Date();
      tx.gatewayResponse = valData;
      await tx.save();

      await CollectionRequest.findByIdAndUpdate(tx.requestId, {
        $set: { paymentStatus: "PAID", status: "PAID" },
      });
    }
    res.json({ success: true });
  } catch (error) {
    console.error("IPN error:", error);
    res.status(500).json({ success: false });
  }
});

export default router;
