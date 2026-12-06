import compression from "compression";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import morgan from "morgan";
import { sql } from "drizzle-orm";
import { corsOptions } from "./config/cors";
import { db } from "./db/client";
import { errorHandler } from "./middlewares/errorHandler";
import { auth } from "./auth/auth";
import { toNodeHandler } from "better-auth/node";
import { requireAuth, type AuthenticatedRequest } from "./middlewares/requireAuth";
import { requireRole } from "./middlewares/requireRole";
import { and, asc, desc, eq, gt, gte, ilike, lt, lte, or, sql as drizzleSql } from "drizzle-orm";
import { addresses, auditLogs, banners, blogPosts, brands, cartItems, carts, categories, collections, contactMessages, coupons, newsletterSubscribers, orderInternalNotes, orderItems, orderStatusHistory, orders, payments, productAttributes, productCollections, productImages, productVariants, products, reviewReports, reviews, siteSettings, users, wishlists } from "./db/schema";
import { sendOrderConfirmation } from "./services/email/emailService";
import { v2 as cloudinary } from "cloudinary";
import { z } from "zod";
import { env } from "./config/env";

export const app = express();

app.set("trust proxy", 1);
app.use(helmet());
app.use(cors(corsOptions));
app.use(compression());

app.use(
  "/api/auth",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);
app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

if (process.env.NODE_ENV !== "test") {
  app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
}

app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

app.get("/api/v1/health", (_request, response) => {
  response.status(200).json({
    success: true,
    data: { status: "ok" },
    message: "Server is healthy",
  });
});

app.get("/api/v1/readiness", (_request, response) => {
  response.status(200).json({
    success: true,
    data: {
      database: Boolean(env.DATABASE_URL),
      betterAuth: Boolean(env.BETTER_AUTH_SECRET && env.BETTER_AUTH_URL),
      googleOAuth: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      resend: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
      cloudinary: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
      sslcommerz: Boolean(env.SSLCOMMERZ_STORE_ID && env.SSLCOMMERZ_STORE_PASSWORD),
    },
  });
});

app.get("/api/v1/health/db", async (_request, response) => {
  if (!db) {
    response.status(503).json({
      success: false,
      message: "DATABASE_URL is not configured",
    });
    return;
  }

  try {
    await db.execute(sql`select 1 as result`);
    response.status(200).json({
      success: true,
      data: { status: "ok" },
      message: "Database connection is healthy",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    response.status(503).json({
      success: false,
      message: `Database connection failed: ${message}`,
    });
  }
});

app.get("/api/v1/me", requireAuth, (request: AuthenticatedRequest, response) => {
  response.status(200).json({
    success: true,
    data: request.authSession,
  });
});

app.get(
  "/api/v1/admin/check",
  requireAuth,
  requireRole("admin", "superadmin"),
  (request: AuthenticatedRequest, response) => {
    response.status(200).json({
      success: true,
      data: {
        role: request.authSession?.user.role,
      },
    });
  },
);

app.get("/api/v1/categories", async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(categories).where(eq(categories.isActive, true)).orderBy(asc(categories.sortOrder), asc(categories.name));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/brands", async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(brands).orderBy(asc(brands.name));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/collections", async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(collections).where(eq(collections.isActive, true)).orderBy(asc(collections.sortOrder), asc(collections.name));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/banners", async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(banners).where(eq(banners.isActive, true)).orderBy(asc(banners.sortOrder));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/products", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const page = Math.max(1, Number(request.query.page) || 1);
    const limit = Math.min(48, Math.max(1, Number(request.query.limit) || 12));
    const search = typeof request.query.search === "string" ? request.query.search.trim() : "";
    const categorySlug = typeof request.query.category === "string" ? request.query.category : "";
    const brandSlug = typeof request.query.brand === "string" ? request.query.brand : "";

    const conditions = [eq(products.status, "active")];
    if (search) conditions.push(or(ilike(products.name, `%${search}%`), ilike(products.description, `%${search}%`))!);

    let categoryId: string | undefined;
    if (categorySlug) {
      const category = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, categorySlug)).limit(1);
      categoryId = category[0]?.id;
      if (categoryId) conditions.push(eq(products.categoryId, categoryId));
    }

    let brandId: string | undefined;
    if (brandSlug) {
      const brand = await db.select({ id: brands.id }).from(brands).where(eq(brands.slug, brandSlug)).limit(1);
      brandId = brand[0]?.id;
      if (brandId) conditions.push(eq(products.brandId, brandId));
    }

    const sort = request.query.sort;
    const orderBy = sort === "price-asc"
      ? asc(products.salePrice)
      : sort === "price-desc"
        ? desc(products.salePrice)
        : sort === "popular"
          ? desc(products.soldCount)
          : desc(products.createdAt);

    const data = await db.select().from(products).where(and(...conditions)).orderBy(orderBy).limit(limit).offset((page - 1) * limit);
    const [{ count }] = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(products).where(and(...conditions));
    response.json({
      success: true,
      data,
      meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/cart", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const userId = request.authSession?.user.id;
  if (!userId) return response.status(401).json({ success: false, message: "Authentication required" });
  try {
    let [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) [cart] = await db.insert(carts).values({ userId }).returning();
    const items = await db.select({
      itemId: cartItems.id,
      variantId: cartItems.variantId,
      quantity: cartItems.quantity,
      stock: productVariants.stock,
      sku: productVariants.sku,
      name: products.name,
      slug: products.slug,
      price: products.salePrice,
      basePrice: products.basePrice,
    }).from(cartItems)
      .innerJoin(productVariants, eq(cartItems.variantId, productVariants.id))
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(eq(cartItems.cartId, cart.id));
    response.json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/cart/items", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ variantId: z.string().uuid(), quantity: z.number().int().positive().max(99) });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid cart item", errors: parsed.error.flatten() });
  try {
    const userId = request.authSession!.user.id;
    let [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) [cart] = await db.insert(carts).values({ userId }).returning();
    const [variant] = await db.select().from(productVariants).where(eq(productVariants.id, parsed.data.variantId)).limit(1);
    if (!variant) return response.status(404).json({ success: false, message: "Variant not found" });
    const [existing] = await db.select().from(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.variantId, parsed.data.variantId))).limit(1);
    const quantity = Math.min(variant.stock, existing ? existing.quantity + parsed.data.quantity : parsed.data.quantity);
    if (existing) await db.update(cartItems).set({ quantity, updatedAt: new Date() }).where(eq(cartItems.id, existing.id));
    else await db.insert(cartItems).values({ cartId: cart.id, variantId: parsed.data.variantId, quantity });
    response.status(201).json({ success: true, message: "Item added" });
  } catch (error) { next(error); }
});

app.post("/api/v1/cart/merge", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const userId = request.authSession?.user.id;
  if (!userId) return response.status(401).json({ success: false, message: "Authentication required" });
  try {
    let [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) [cart] = await db.insert(carts).values({ userId }).returning();
    const guestItems = Array.isArray(request.body?.items) ? request.body.items as Array<{ variantId: string; quantity: number }> : [];
    for (const guestItem of guestItems) {
      const [variant] = await db.select().from(productVariants).where(eq(productVariants.id, guestItem.variantId)).limit(1);
      if (!variant) continue;
      const [existing] = await db.select().from(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.variantId, variant.id))).limit(1);
      const quantity = Math.min(variant.stock, existing ? existing.quantity + guestItem.quantity : guestItem.quantity);
      if (existing) await db.update(cartItems).set({ quantity }).where(eq(cartItems.id, existing.id));
      else await db.insert(cartItems).values({ cartId: cart.id, variantId: variant.id, quantity });
    }
    response.json({ success: true, message: "Guest cart merged", data: { merged: guestItems.length } });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/cart/items/:variantId", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [cart] = await db.select().from(carts).where(eq(carts.userId, request.authSession!.user.id)).limit(1);
    if (!cart) return response.status(404).json({ success: false, message: "Cart not found" });
    await db.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.variantId, String(request.params.variantId))));
    response.json({ success: true, message: "Item removed" });
  } catch (error) { next(error); }
});

app.put("/api/v1/cart/items/:variantId", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const userId = request.authSession?.user.id;
  if (!userId) return response.status(401).json({ success: false, message: "Authentication required" });
  try {
    const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) return response.status(404).json({ success: false, message: "Cart not found" });
    const quantity = Math.max(0, Number(request.body?.quantity) || 0);
    const variantId = String(request.params.variantId);
    if (quantity === 0) await db.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.variantId, variantId)));
    else await db.update(cartItems).set({ quantity }).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.variantId, variantId)));
    response.json({ success: true, message: "Cart updated" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/search", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const query = typeof request.query.q === "string" ? request.query.q.trim() : "";
    if (!query) return response.json({ success: true, data: [] });
    const data = await db.select().from(products)
      .where(and(eq(products.status, "active"), or(ilike(products.name, `%${query}%`), ilike(products.shortDescription, `%${query}%`))!))
      .orderBy(desc(products.isFeatured), asc(products.name))
      .limit(8);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/collections/:slug", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [collection] = await db.select().from(collections).where(eq(collections.slug, request.params.slug)).limit(1);
    if (!collection) return response.status(404).json({ success: false, message: "Collection not found" });
    const data = await db.select({ product: products })
      .from(productCollections)
      .innerJoin(products, eq(productCollections.productId, products.id))
      .where(and(eq(productCollections.collectionId, collection.id), eq(products.status, "active")));
    response.json({ success: true, data: { ...collection, products: data.map((row) => row.product) } });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/products/:slug", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [product] = await db.select().from(products).where(and(eq(products.slug, request.params.slug), eq(products.status, "active"))).limit(1);
    if (!product) return response.status(404).json({ success: false, message: "Product not found" });
    const [images, variants] = await Promise.all([
      db.select().from(productImages).where(eq(productImages.productId, product.id)).orderBy(asc(productImages.sortOrder)),
      db.select().from(productVariants).where(eq(productVariants.productId, product.id)).orderBy(asc(productVariants.sku)),
    ]);
    response.json({ success: true, data: { ...product, images, variants } });
  } catch (error) {
    next(error);
  }
});

const checkoutSchema = z.object({
  contact: z.object({
    name: z.string().min(2),
    phone: z.string().regex(/^(\+?8801|01)\d{9}$/),
    email: z.string().email().optional(),
  }),
  address: z.object({
    division: z.string().min(2),
    district: z.string().min(2),
    upazila: z.string().min(2),
    addressLine: z.string().min(5),
    deliveryNote: z.string().optional(),
  }),
  paymentMethod: z.enum(["cod", "bkash", "nagad", "rocket", "card"]),
  couponCode: z.string().optional(),
  items: z.array(z.object({ variantId: z.string().uuid(), quantity: z.number().int().positive().max(99) })).min(1),
});

app.post("/api/v1/orders", async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = checkoutSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid checkout details", errors: parsed.error.flatten() });
  try {
    const input = parsed.data;
    let subtotal = 0;
    const resolvedItems: Array<{ variantId: string; productId: string; productName: string; productImage: string | null; variantName: string; price: number; quantity: number }> = [];

    for (const item of input.items) {
      const [row] = await db.select({
        variantId: productVariants.id,
        stock: productVariants.stock,
        size: productVariants.size,
        color: productVariants.color,
        priceOverride: productVariants.priceOverride,
        productId: products.id,
        productName: products.name,
        basePrice: products.basePrice,
        salePrice: products.salePrice,
      }).from(productVariants).innerJoin(products, eq(productVariants.productId, products.id)).where(eq(productVariants.id, item.variantId)).limit(1);
      if (!row || row.stock < item.quantity) return response.status(409).json({ success: false, message: row ? "Insufficient stock" : "Variant not found" });
      const price = Number(row.priceOverride ?? row.salePrice ?? row.basePrice);
      subtotal += price * item.quantity;
      resolvedItems.push({
        variantId: row.variantId,
        productId: row.productId,
        productName: row.productName,
        productImage: null,
        variantName: [row.color, row.size].filter(Boolean).join(" / "),
        price,
        quantity: item.quantity,
      });
    }

    let discount = 0;
    let appliedCouponId: string | null = null;
    if (input.couponCode) {
      const [coupon] = await db.select().from(coupons).where(and(eq(coupons.code, input.couponCode.toUpperCase()), eq(coupons.isActive, true))).limit(1);
      if (coupon && Number(coupon.minOrder) <= subtotal && (!coupon.expiresAt || coupon.expiresAt > new Date())) {
        appliedCouponId = coupon.id;
        discount = coupon.type === "percent"
          ? subtotal * (Number(coupon.value) / 100)
          : Number(coupon.value);
        if (coupon.maxDiscount) discount = Math.min(discount, Number(coupon.maxDiscount));
      }
    }
    const insideDhaka = input.address.division.toLowerCase() === "dhaka";
    const shippingFee = insideDhaka
      ? (subtotal - discount >= 3000 ? 0 : 60)
      : (subtotal - discount >= 5000 ? 0 : 120);
    const total = subtotal - discount + shippingFee;
    const date = new Date();
    const dateKey = date.toISOString().slice(0, 10).replaceAll("-", "");
    const randomSuffix = String(Date.now()).slice(-4);
    const orderNo = `BD-${dateKey}-${randomSuffix}`;
    const userId = request.authSession?.user.id;

    for (const item of resolvedItems) {
      const [updatedVariant] = await db.update(productVariants)
        .set({ stock: drizzleSql`${productVariants.stock} - ${item.quantity}` })
        .where(and(eq(productVariants.id, item.variantId), gt(productVariants.stock, item.quantity - 1)))
        .returning({ id: productVariants.id });
      if (!updatedVariant) return response.status(409).json({ success: false, message: "Stock changed during checkout" });
    }

    const [order] = await db.insert(orders).values({
      orderNo,
      userId: userId ?? null,
      paymentMethod: input.paymentMethod,
      subtotal: subtotal.toFixed(2),
      discount: discount.toFixed(2),
      shippingFee: shippingFee.toFixed(2),
      total: total.toFixed(2),
      shippingAddress: { contact: input.contact, address: input.address },
      couponCode: input.couponCode ?? null,
      status: "pending",
      paymentStatus: input.paymentMethod === "cod" ? "pending" : "pending",
    }).returning();

    for (const item of resolvedItems) {
      await db.insert(orderItems).values({
        orderId: order.id,
        productId: item.productId,
        productName: item.productName,
        productImage: item.productImage,
        variantId: item.variantId,
        variantName: item.variantName,
        price: item.price.toFixed(2),
        quantity: item.quantity,
      });
    }
    await db.insert(orderStatusHistory).values({ orderId: order.id, status: "pending", note: "Order created" });
    await db.insert(payments).values({
      orderId: order.id,
      provider: input.paymentMethod === "cod" ? "cod" : "mock",
      method: input.paymentMethod,
      amount: total.toFixed(2),
      status: "pending",
    });
    if (appliedCouponId) {
      await db.update(coupons).set({ usedCount: drizzleSql`${coupons.usedCount} + 1` }).where(eq(coupons.id, appliedCouponId));
    }
    if (input.contact.email) {
      await sendOrderConfirmation(input.contact.email, orderNo, total).catch(() => undefined);
    }

    response.status(201).json({ success: true, data: { orderNo, orderId: order.id, subtotal, discount, shippingFee, total }, message: "Order placed successfully" });
  } catch (error) {
    next(error);
  }
});

const collectionSchema = z.object({
  name: z.string().min(2),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().optional(),
  bannerImage: z.string().url().optional(),
  isFeatured: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

app.post("/api/v1/admin/collections", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = collectionSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid collection", errors: parsed.error.flatten() });
  try {
    const [collection] = await db.insert(collections).values(parsed.data).returning();
    response.status(201).json({ success: true, data: collection, message: "Collection created" });
  } catch (error) {
    next(error);
  }
});

app.put("/api/v1/admin/collections/:id", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = collectionSchema.partial().safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid collection", errors: parsed.error.flatten() });
  try {
    const [collection] = await db.update(collections).set({ ...parsed.data, updatedAt: new Date() }).where(eq(collections.id, String(request.params.id))).returning();
    if (!collection) return response.status(404).json({ success: false, message: "Collection not found" });
    response.json({ success: true, data: collection, message: "Collection updated" });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/admin/collections/:id", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    await db.delete(collections).where(eq(collections.id, String(request.params.id)));
    response.json({ success: true, message: "Collection deleted" });
  } catch (error) {
    next(error);
  }
});

const productSchema = z.object({
  name: z.string().min(2),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  shortDescription: z.string().optional(),
  description: z.string().optional(),
  categoryId: z.string().uuid().optional(),
  brandId: z.string().uuid().optional(),
  basePrice: z.coerce.number().positive(),
  salePrice: z.coerce.number().positive().optional(),
  sku: z.string().optional(),
  status: z.enum(["draft", "active", "archived"]).optional(),
  isFeatured: z.boolean().optional(),
  isNew: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  collectionIds: z.array(z.string().uuid()).optional(),
});

app.post("/api/v1/admin/products", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = productSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid product", errors: parsed.error.flatten() });
  try {
    const { collectionIds, basePrice, salePrice, ...productInput } = parsed.data;
    const [product] = await db.insert(products).values({
      ...productInput,
      basePrice: basePrice.toFixed(2),
      salePrice: salePrice?.toFixed(2) ?? null,
    }).returning();
    if (collectionIds) {
      for (const collectionId of collectionIds) {
        await db.insert(productCollections).values({ productId: product.id, collectionId }).onConflictDoNothing();
      }
    }
    response.status(201).json({ success: true, data: product, message: "Product created" });
  } catch (error) {
    next(error);
  }
});

app.put("/api/v1/admin/products/:id", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = productSchema.partial().safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid product", errors: parsed.error.flatten() });
  try {
    const { collectionIds, basePrice, salePrice, ...productInput } = parsed.data;
    const [product] = await db.update(products).set({
      ...productInput,
      ...(basePrice !== undefined ? { basePrice: basePrice.toFixed(2) } : {}),
      ...(salePrice !== undefined ? { salePrice: salePrice.toFixed(2) } : {}),
      updatedAt: new Date(),
    }).where(eq(products.id, String(request.params.id))).returning();
    if (!product) return response.status(404).json({ success: false, message: "Product not found" });
    if (collectionIds) {
      await db.delete(productCollections).where(eq(productCollections.productId, product.id));
      for (const collectionId of collectionIds) await db.insert(productCollections).values({ productId: product.id, collectionId }).onConflictDoNothing();
    }
    response.json({ success: true, data: product, message: "Product updated" });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/admin/products/:id", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const productId = String(request.params.id);
    const [used] = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(orderItems).where(eq(orderItems.productId, productId));
    if (used.count > 0) {
      await db.update(products).set({ status: "archived", updatedAt: new Date() }).where(eq(products.id, productId));
      return response.json({ success: true, message: "Product archived because it appears in past orders" });
    }
    await db.delete(products).where(eq(products.id, productId));
    response.json({ success: true, message: "Product deleted" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/dashboard-summary", requireAuth, requireRole("moderator", "agent", "admin", "superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [[orderStats], statusRows, [customerStats], [reviewStats], [reportStats]] = await Promise.all([
      db.select({
        totalOrders: drizzleSql<number>`count(*)::int`,
        newOrders: drizzleSql<number>`count(*) filter (where ${orders.status} = 'pending')::int`,
        todayOrders: drizzleSql<number>`count(*) filter (where ${orders.createdAt} >= date_trunc('day', now()))::int`,
        revenue: drizzleSql<string>`coalesce(sum(case when ${orders.paymentStatus} = 'paid' then ${orders.total} else 0 end), 0)::text`,
      }).from(orders),
      db.select({ status: orders.status, count: drizzleSql<number>`count(*)::int` }).from(orders).groupBy(orders.status),
      db.select({ customers: drizzleSql<number>`count(*)::int` }).from(users).where(eq(users.role, "user")),
      db.select({ pendingReviews: drizzleSql<number>`count(*)::int` }).from(reviews).where(eq(reviews.status, "pending")),
      db.select({ reportedContent: drizzleSql<number>`count(*)::int` }).from(reviewReports).where(eq(reviewReports.status, "pending")),
    ]);

    const [lowStock, topProducts] = await Promise.all([
      db.select({ sku: productVariants.sku, stock: productVariants.stock }).from(productVariants).where(lt(productVariants.stock, 10)).orderBy(asc(productVariants.stock)).limit(10),
      db.select({ name: orderItems.productName, quantity: drizzleSql<number>`sum(${orderItems.quantity})::int` })
        .from(orderItems)
        .groupBy(orderItems.productName)
        .orderBy(desc(drizzleSql`sum(${orderItems.quantity})`))
        .limit(5),
    ]);
    response.json({
      success: true,
      data: {
        ...orderStats,
        ...customerStats,
        ...reviewStats,
        ...reportStats,
        ordersByStatus: statusRows,
        lowStock,
        topProducts,
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/orders", requireAuth, requireRole("agent", "admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const status = typeof request.query.status === "string" ? request.query.status : undefined;
  const paymentMethod = typeof request.query.paymentMethod === "string" ? request.query.paymentMethod : undefined;
  const search = typeof request.query.search === "string" ? request.query.search.trim() : "";
  const from = typeof request.query.from === "string" ? new Date(request.query.from) : undefined;
  const to = typeof request.query.to === "string" ? new Date(request.query.to) : undefined;
  const orderStatuses = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "returned", "refunded"] as const;
  if (status && !orderStatuses.includes(status as (typeof orderStatuses)[number])) return response.status(400).json({ success: false, message: "Invalid order status filter" });
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) return response.status(400).json({ success: false, message: "Invalid date filter" });
  try {
    const filters = [
      status ? eq(orders.status, status) : undefined,
      paymentMethod ? eq(orders.paymentMethod, paymentMethod) : undefined,
      from ? gte(orders.createdAt, from) : undefined,
      to ? lte(orders.createdAt, to) : undefined,
      search
        ? or(
            ilike(orders.orderNo, `%${search}%`),
            drizzleSql`(${orders.shippingAddress} -> 'contact' ->> 'phone') ILIKE ${`%${search}%`}`,
          )
        : undefined,
    ].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
    const data = await db.select().from(orders).where(filters.length ? and(...filters) : undefined).orderBy(desc(orders.createdAt)).limit(200);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/orders/:id", requireAuth, requireRole("agent", "admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const orderId = String(request.params.id);
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    const [items, history, internalNotes] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
      db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderId)).orderBy(asc(orderStatusHistory.createdAt)),
      db.select().from(orderInternalNotes).where(eq(orderInternalNotes.orderId, orderId)).orderBy(asc(orderInternalNotes.createdAt)),
    ]);
    response.json({ success: true, data: { ...order, items, history, internalNotes } });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/v1/admin/orders/:id/status", requireAuth, requireRole("agent", "admin", "superadmin"), async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const status = z.enum(["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "returned", "refunded"]).safeParse(request.body?.status);
  if (!status.success) return response.status(400).json({ success: false, message: "Invalid order status" });
  try {
    const orderId = String(request.params.id);
    const [current] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!current) return response.status(404).json({ success: false, message: "Order not found" });
    const transitions: Record<string, string[]> = {
      pending: ["confirmed", "cancelled"],
      confirmed: ["processing", "cancelled"],
      processing: ["shipped", "cancelled"],
      shipped: ["delivered", "returned"],
      delivered: ["returned", "refunded"],
      returned: ["refunded"],
      cancelled: [],
      refunded: [],
    };
    if (!transitions[current.status]?.includes(status.data)) {
      return response.status(409).json({ success: false, message: `Order cannot move from ${current.status} to ${status.data}` });
    }
    const [order] = await db.update(orders).set({ status: status.data, updatedAt: new Date(), ...(status.data === "delivered" ? { paymentStatus: "paid" } : {}) }).where(eq(orders.id, String(request.params.id))).returning();
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    await db.insert(orderStatusHistory).values({ orderId: order.id, status: status.data, changedBy: request.authSession?.user.id ?? null });
    await db.insert(auditLogs).values({ actorId: request.authSession?.user.id ?? null, action: "order.status.changed", entity: "order", entityId: order.id, meta: { status: status.data } });
    response.json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/admin/orders/:id/notes", requireAuth, requireRole("agent", "admin", "superadmin"), async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const body = z.string().trim().min(1).max(2000).safeParse(request.body?.body);
  if (!body.success) return response.status(400).json({ success: false, message: "Note must be between 1 and 2000 characters" });
  try {
    const orderId = String(request.params.id);
    const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    const [note] = await db.insert(orderInternalNotes).values({
      orderId,
      authorId: request.authSession?.user.id ?? null,
      body: body.data,
    }).returning();
    await db.insert(auditLogs).values({
      actorId: request.authSession?.user.id ?? null,
      action: "order.note.added",
      entity: "order",
      entityId: orderId,
    });
    response.status(201).json({ success: true, data: note });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/customers", requireAuth, requireRole("agent", "admin", "superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role, banned: users.banned, banReason: users.banReason, createdAt: users.createdAt }).from(users).orderBy(desc(users.createdAt)).limit(200);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/admin/coupons", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ code: z.string().min(3), type: z.enum(["percent", "fixed"]), value: z.coerce.number().positive(), minOrder: z.coerce.number().nonnegative().optional(), maxDiscount: z.coerce.number().positive().optional(), usageLimit: z.number().int().positive().optional(), isActive: z.boolean().optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid coupon", errors: parsed.error.flatten() });
  try {
    const [coupon] = await db.insert(coupons).values({ ...parsed.data, code: parsed.data.code.toUpperCase(), value: parsed.data.value.toFixed(2), minOrder: parsed.data.minOrder?.toFixed(2) ?? "0", maxDiscount: parsed.data.maxDiscount?.toFixed(2) ?? null }).returning();
    response.status(201).json({ success: true, data: coupon });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/admin/banners", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ title: z.string().min(2), image: z.string().url(), link: z.string().optional(), position: z.enum(["hero", "mid", "footer"]).optional(), sortOrder: z.number().int().optional(), isActive: z.boolean().optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid banner", errors: parsed.error.flatten() });
  try {
    const [banner] = await db.insert(banners).values(parsed.data).returning();
    response.status(201).json({ success: true, data: banner });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/reviews", requireAuth, requireRole("moderator", "admin", "superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(reviews).where(eq(reviews.status, "pending")).orderBy(desc(reviews.createdAt)).limit(100);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/v1/admin/reviews/:id", requireAuth, requireRole("moderator", "admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const status = z.enum(["pending", "approved", "hidden"]).safeParse(request.body?.status);
  if (!status.success) return response.status(400).json({ success: false, message: "Invalid review status" });
  try {
    const [review] = await db.update(reviews).set({ status: status.data, updatedAt: new Date() }).where(eq(reviews.id, String(request.params.id))).returning();
    if (!review) return response.status(404).json({ success: false, message: "Review not found" });
    response.json({ success: true, data: review });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/admin/reviews/:id", requireAuth, requireRole("moderator", "admin", "superadmin"), async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const reviewId = String(request.params.id);
    const [review] = await db.delete(reviews).where(eq(reviews.id, reviewId)).returning({ id: reviews.id });
    if (!review) return response.status(404).json({ success: false, message: "Review not found" });
    await db.insert(auditLogs).values({
      actorId: request.authSession?.user.id ?? null,
      action: "review.deleted",
      entity: "review",
      entityId: reviewId,
    });
    response.json({ success: true, message: "Review deleted" });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/reviews/:id/report", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const reason = z.string().trim().min(3).max(500).safeParse(request.body?.reason);
  if (!reason.success) return response.status(400).json({ success: false, message: "Report reason must be between 3 and 500 characters" });
  try {
    const reviewId = String(request.params.id);
    const [review] = await db.select({ id: reviews.id, userId: reviews.userId }).from(reviews).where(eq(reviews.id, reviewId)).limit(1);
    if (!review) return response.status(404).json({ success: false, message: "Review not found" });
    if (review.userId === request.authSession?.user.id) return response.status(403).json({ success: false, message: "You cannot report your own review" });
    const [report] = await db.insert(reviewReports).values({
      reviewId,
      reporterId: request.authSession?.user.id ?? null,
      reason: reason.data,
    }).returning();
    response.status(201).json({ success: true, data: report });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/reports", requireAuth, requireRole("moderator", "admin", "superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select({
      id: reviewReports.id,
      reviewId: reviewReports.reviewId,
      reason: reviewReports.reason,
      createdAt: reviewReports.createdAt,
      reviewTitle: reviews.title,
      reviewBody: reviews.body,
      rating: reviews.rating,
    }).from(reviewReports)
      .innerJoin(reviews, eq(reviewReports.reviewId, reviews.id))
      .where(eq(reviewReports.status, "pending"))
      .orderBy(desc(reviewReports.createdAt))
      .limit(100);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/v1/admin/reports/:id", requireAuth, requireRole("moderator", "admin", "superadmin"), async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const status = z.enum(["resolved", "dismissed"]).safeParse(request.body?.status);
  if (!status.success) return response.status(400).json({ success: false, message: "Invalid report status" });
  try {
    const [report] = await db.update(reviewReports).set({
      status: status.data,
      resolvedBy: request.authSession?.user.id ?? null,
      resolvedAt: new Date(),
    }).where(and(eq(reviewReports.id, String(request.params.id)), eq(reviewReports.status, "pending"))).returning();
    if (!report) return response.status(404).json({ success: false, message: "Pending report not found" });
    await db.insert(auditLogs).values({
      actorId: request.authSession?.user.id ?? null,
      action: "review.report.resolved",
      entity: "review_report",
      entityId: report.id,
      meta: { status: status.data },
    });
    response.json({ success: true, data: report });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/audit-log", requireAuth, requireRole("superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/settings", requireAuth, requireRole("superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(siteSettings);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/payments/mock/:orderNo/:action", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const action = z.enum(["success", "fail", "cancel"]).safeParse(request.params.action);
  if (!action.success) return response.status(400).json({ success: false, message: "Invalid payment action" });
  try {
    const [order] = await db.select().from(orders).where(eq(orders.orderNo, String(request.params.orderNo))).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    const paymentStatus = action.data === "success" ? "paid" : action.data === "fail" ? "failed" : "cancelled";
    await db.update(orders).set({ paymentStatus, updatedAt: new Date() }).where(eq(orders.id, order.id));
    await db.update(payments).set({ status: paymentStatus, transactionId: action.data === "success" ? `MOCK-${order.orderNo}` : null, rawResponse: { demo: true, action: action.data } }).where(eq(payments.orderId, order.id));
    response.json({ success: true, data: { orderNo: order.orderNo, paymentStatus } });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/payments/ipn", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const orderNo = String(request.body?.orderNo ?? "");
  const status = z.enum(["paid", "failed", "cancelled"]).safeParse(request.body?.status);
  if (!status.success) return response.status(400).json({ success: false, message: "Invalid IPN payload" });
  try {
    const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo)).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    if (order.paymentStatus !== "paid") {
      await db.update(orders).set({ paymentStatus: status.data, updatedAt: new Date() }).where(eq(orders.id, order.id));
      await db.update(payments).set({ status: status.data, transactionId: request.body?.transactionId ?? null, rawResponse: request.body ?? {} }).where(eq(payments.orderId, order.id));
    }
    response.json({ success: true, data: { orderNo, paymentStatus: status.data } });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/reviews", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const productId = typeof request.query.productId === "string" ? request.query.productId : "";
  try {
    const data = productId
      ? await db.select().from(reviews).where(and(eq(reviews.productId, productId), eq(reviews.status, "approved")))
      : await db.select().from(reviews).where(eq(reviews.status, "approved")).limit(100);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/reviews", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ productId: z.string().uuid(), rating: z.number().int().min(1).max(5), title: z.string().optional(), body: z.string().optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid review", errors: parsed.error.flatten() });
  try {
    const [review] = await db.insert(reviews).values({ ...parsed.data, userId: request.authSession!.user.id, status: "pending", verifiedPurchase: false }).returning();
    response.status(201).json({ success: true, data: review, message: "Review submitted for approval" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/wishlist", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select({ wishlistId: wishlists.id, productId: wishlists.productId }).from(wishlists).where(eq(wishlists.userId, request.authSession!.user.id));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/wishlist", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const productId = z.string().uuid().safeParse(request.body?.productId);
  if (!productId.success) return response.status(400).json({ success: false, message: "Invalid product" });
  try {
    await db.insert(wishlists).values({ userId: request.authSession!.user.id, productId: productId.data }).onConflictDoNothing();
    response.status(201).json({ success: true, message: "Added to wishlist" });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/wishlist/:productId", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    await db.delete(wishlists).where(and(eq(wishlists.userId, request.authSession!.user.id), eq(wishlists.productId, String(request.params.productId))));
    response.json({ success: true, message: "Removed from wishlist" });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/newsletter", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const email = z.string().email().safeParse(request.body?.email);
  if (!email.success) return response.status(400).json({ success: false, message: "Invalid email" });
  try {
    await db.insert(newsletterSubscribers).values({ email: email.data }).onConflictDoNothing();
    response.status(201).json({ success: true, message: "Subscribed" });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/contact", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ name: z.string().min(2), email: z.string().email(), phone: z.string().optional(), subject: z.string().min(2), message: z.string().min(10) });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid contact details", errors: parsed.error.flatten() });
  try {
    await db.insert(contactMessages).values(parsed.data);
    response.status(201).json({ success: true, message: "Message sent" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/blog", async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(blogPosts).where(eq(blogPosts.status, "published")).orderBy(desc(blogPosts.publishedAt));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/blog/:slug", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [post] = await db.select().from(blogPosts).where(and(eq(blogPosts.slug, String(request.params.slug)), eq(blogPosts.status, "published"))).limit(1);
    if (!post) return response.status(404).json({ success: false, message: "Post not found" });
    response.json({ success: true, data: post });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/account/profile", requireAuth, async (request: AuthenticatedRequest, response) => {
  response.json({ success: true, data: request.authSession?.user });
});

app.patch("/api/v1/account/profile", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ name: z.string().min(2).optional(), phone: z.string().regex(/^(\+?8801|01)\d{9}$/).optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid profile", errors: parsed.error.flatten() });
  try {
    const [user] = await db.update(users).set({ ...parsed.data, updatedAt: new Date() }).where(eq(users.id, request.authSession!.user.id)).returning();
    response.json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/account/addresses", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(addresses).where(eq(addresses.userId, request.authSession!.user.id)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/account/addresses", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ name: z.string().min(2), phone: z.string().regex(/^(\+?8801|01)\d{9}$/), division: z.string().min(2), district: z.string().min(2), upazila: z.string().min(2), addressLine: z.string().min(5), isDefault: z.boolean().optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid address", errors: parsed.error.flatten() });
  try {
    if (parsed.data.isDefault) await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, request.authSession!.user.id));
    const [address] = await db.insert(addresses).values({ ...parsed.data, userId: request.authSession!.user.id }).returning();
    response.status(201).json({ success: true, data: address });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/account/addresses/:id", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    await db.delete(addresses).where(and(eq(addresses.id, String(request.params.id)), eq(addresses.userId, request.authSession!.user.id)));
    response.json({ success: true, message: "Address deleted" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/account/orders", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(orders).where(eq(orders.userId, request.authSession!.user.id)).orderBy(desc(orders.createdAt));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/account/reviews", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select({
      id: reviews.id,
      productId: reviews.productId,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      status: reviews.status,
      createdAt: reviews.createdAt,
      productName: products.name,
    }).from(reviews)
      .leftJoin(products, eq(reviews.productId, products.id))
      .where(eq(reviews.userId, String(request.authSession?.user.id)))
      .orderBy(desc(reviews.createdAt));
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/account/orders/:id", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [order] = await db.select().from(orders).where(and(eq(orders.id, String(request.params.id)), eq(orders.userId, request.authSession!.user.id))).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const history = await db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id)).orderBy(desc(orderStatusHistory.createdAt));
    response.json({ success: true, data: { ...order, items, history } });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/account/orders/:id/cancel", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [order] = await db.select().from(orders).where(and(eq(orders.id, String(request.params.id)), eq(orders.userId, request.authSession!.user.id))).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    if (order.status !== "pending") return response.status(409).json({ success: false, message: "Only pending orders can be cancelled" });
    const [updated] = await db.update(orders).set({ status: "cancelled", updatedAt: new Date() }).where(eq(orders.id, order.id)).returning();
    await db.insert(orderStatusHistory).values({ orderId: order.id, status: "cancelled", note: "Cancelled by customer", changedBy: request.authSession!.user.id });
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    for (const item of items) {
      if (item.variantId) {
        const [variant] = await db.select({ stock: productVariants.stock }).from(productVariants).where(eq(productVariants.id, item.variantId)).limit(1);
        if (variant) await db.update(productVariants).set({ stock: variant.stock + item.quantity }).where(eq(productVariants.id, item.variantId));
      }
    }
    response.json({ success: true, data: updated, message: "Order cancelled" });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/account/orders/:id/reorder", requireAuth, async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [order] = await db.select().from(orders).where(and(eq(orders.id, String(request.params.id)), eq(orders.userId, request.authSession!.user.id))).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    const items = await db.select({ variantId: orderItems.variantId, quantity: orderItems.quantity }).from(orderItems).where(eq(orderItems.orderId, order.id));
    response.json({ success: true, data: { items: items.filter((item) => item.variantId !== null) } });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/orders/track", async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const orderNo = typeof request.query.orderNo === "string" ? request.query.orderNo : "";
  const phone = typeof request.query.phone === "string" ? request.query.phone : "";
  try {
    const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo)).limit(1);
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    const shippingAddress = order.shippingAddress as { contact?: { phone?: string } };
    if (!phone || shippingAddress.contact?.phone !== phone) return response.status(404).json({ success: false, message: "Order not found" });
    const history = await db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id));
    response.json({ success: true, data: { orderNo: order.orderNo, status: order.status, paymentStatus: order.paymentStatus, trackingId: order.trackingId, history } });
  } catch (error) {
    next(error);
  }
});

const categorySchema = z.object({ name: z.string().min(2), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), image: z.string().url().optional(), description: z.string().optional(), parentId: z.string().uuid().optional(), sortOrder: z.number().int().optional(), isActive: z.boolean().optional() });

app.post("/api/v1/admin/categories", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = categorySchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid category", errors: parsed.error.flatten() });
  try {
    const [category] = await db.insert(categories).values(parsed.data).returning();
    response.status(201).json({ success: true, data: category });
  } catch (error) { next(error); }
});

app.put("/api/v1/admin/categories/:id", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = categorySchema.partial().safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid category", errors: parsed.error.flatten() });
  try {
    const [category] = await db.update(categories).set({ ...parsed.data, updatedAt: new Date() }).where(eq(categories.id, String(request.params.id))).returning();
    if (!category) return response.status(404).json({ success: false, message: "Category not found" });
    response.json({ success: true, data: category });
  } catch (error) { next(error); }
});

app.delete("/api/v1/admin/categories/:id", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    await db.delete(categories).where(eq(categories.id, String(request.params.id)));
    response.json({ success: true, message: "Category deleted" });
  } catch (error) { next(error); }
});

const brandSchema = z.object({ name: z.string().min(2), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), logo: z.string().url().optional() });
app.post("/api/v1/admin/brands", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const parsed = brandSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid brand", errors: parsed.error.flatten() });
  try {
    const [brand] = await db.insert(brands).values(parsed.data).returning();
    response.status(201).json({ success: true, data: brand });
  } catch (error) { next(error); }
});

app.patch("/api/v1/admin/staff/:id/role", requireAuth, requireRole("admin", "superadmin"), async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const role = z.enum(["user", "moderator", "agent", "admin"]).safeParse(request.body?.role);
  if (!role.success) return response.status(400).json({ success: false, message: "Invalid role" });
  try {
    const targetId = String(request.params.id);
    const [target] = await db.select({ role: users.role }).from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) return response.status(404).json({ success: false, message: "User not found" });
    const actorRole = request.authSession?.user.role;
    if (target.role === "superadmin" || targetId === request.authSession?.user.id) {
      return response.status(403).json({ success: false, message: "This account cannot be changed through staff management" });
    }
    if (actorRole !== "superadmin" && (role.data === "admin" || target.role === "admin")) {
      return response.status(403).json({ success: false, message: "Only superadmins can manage admin accounts" });
    }
    const [user] = await db.update(users).set({ role: role.data, updatedAt: new Date() }).where(eq(users.id, String(request.params.id))).returning({ id: users.id, role: users.role, email: users.email });
    if (!user) return response.status(404).json({ success: false, message: "User not found" });
    await db.insert(auditLogs).values({ actorId: request.authSession?.user.id ?? null, action: "staff.role.changed", entity: "user", entityId: String(request.params.id), meta: { role: role.data } });
    response.json({ success: true, data: user });
  } catch (error) { next(error); }
});

app.patch("/api/v1/admin/users/:id/ban", requireAuth, requireRole("superadmin"), async (request: AuthenticatedRequest, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const input = z.object({
    banned: z.boolean(),
    reason: z.string().trim().min(3).max(500).optional(),
  }).safeParse(request.body);
  if (!input.success) return response.status(400).json({ success: false, message: "Invalid ban request", errors: input.error.flatten() });
  if (String(request.params.id) === request.authSession?.user.id) return response.status(403).json({ success: false, message: "You cannot ban your own account" });
  if (input.data.banned && !input.data.reason) return response.status(400).json({ success: false, message: "A reason is required when banning a user" });
  try {
    const userId = String(request.params.id);
    const [target] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
    if (!target) return response.status(404).json({ success: false, message: "User not found" });
    if (target.role !== "user") return response.status(403).json({ success: false, message: "Only customer accounts can be banned here" });
    const [user] = await db.update(users).set({
      banned: input.data.banned,
      banReason: input.data.banned ? input.data.reason ?? null : null,
      banExpires: null,
      updatedAt: new Date(),
    }).where(eq(users.id, userId)).returning({ id: users.id, email: users.email, banned: users.banned, banReason: users.banReason });
    await db.insert(auditLogs).values({
      actorId: request.authSession?.user.id ?? null,
      action: input.data.banned ? "user.banned" : "user.unbanned",
      entity: "user",
      entityId: userId,
      meta: input.data.banned ? { reason: input.data.reason } : null,
    });
    response.json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/analytics", requireAuth, requireRole("admin", "superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [[orderStats], [productStats], [customerStats], lowStock] = await Promise.all([
      db.select({ orders: drizzleSql<number>`count(*)::int`, revenue: drizzleSql<string>`coalesce(sum(total),0)::text` }).from(orders),
      db.select({ products: drizzleSql<number>`count(*)::int` }).from(products).where(eq(products.status, "active")),
      db.select({ customers: drizzleSql<number>`count(*)::int` }).from(users).where(eq(users.role, "user")),
      db.select({ id: productVariants.id, sku: productVariants.sku, stock: productVariants.stock }).from(productVariants).where(lt(productVariants.stock, 10)).limit(50),
    ]);
    response.json({ success: true, data: { ...orderStats, ...productStats, ...customerStats, lowStock } });
  } catch (error) { next(error); }
});

app.post("/api/v1/admin/products/:id/variants", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ sku: z.string().min(2), size: z.string().optional(), color: z.string().optional(), priceOverride: z.number().positive().optional(), stock: z.number().int().nonnegative(), image: z.string().url().optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid variant", errors: parsed.error.flatten() });
  try {
    const [variant] = await db.insert(productVariants).values({ ...parsed.data, productId: String(request.params.id), priceOverride: parsed.data.priceOverride?.toFixed(2) ?? null }).returning();
    response.status(201).json({ success: true, data: variant });
  } catch (error) { next(error); }
});

app.post("/api/v1/admin/products/:id/images", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ url: z.string().url(), publicId: z.string().optional(), alt: z.string().optional(), sortOrder: z.number().int().optional() });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid image", errors: parsed.error.flatten() });
  try {
    const [image] = await db.insert(productImages).values({ ...parsed.data, productId: String(request.params.id) }).returning();
    response.status(201).json({ success: true, data: image });
  } catch (error) { next(error); }
});

app.delete("/api/v1/admin/products/:id/images/:imageId", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const [image] = await db.select().from(productImages).where(and(eq(productImages.id, String(request.params.imageId)), eq(productImages.productId, String(request.params.id)))).limit(1);
    if (!image) return response.status(404).json({ success: false, message: "Image not found" });
    if (image.publicId) {
      cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
      await cloudinary.uploader.destroy(image.publicId).catch(() => undefined);
    }
    await db.delete(productImages).where(eq(productImages.id, image.id));
    response.json({ success: true, message: "Image deleted" });
  } catch (error) { next(error); }
});

app.post("/api/v1/admin/products/:id/specs", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const schema = z.object({ key: z.string().min(1), value: z.string().min(1) });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid specification", errors: parsed.error.flatten() });
  try {
    const [attribute] = await db.insert(productAttributes).values({ ...parsed.data, productId: String(request.params.id) }).returning();
    response.status(201).json({ success: true, data: attribute });
  } catch (error) { next(error); }
});

app.patch("/api/v1/admin/inventory/:variantId", requireAuth, requireRole("admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const stock = z.number().int().nonnegative().safeParse(request.body?.stock);
  if (!stock.success) return response.status(400).json({ success: false, message: "Invalid stock" });
  try {
    const [variant] = await db.update(productVariants).set({ stock: stock.data, updatedAt: new Date() }).where(eq(productVariants.id, String(request.params.variantId))).returning();
    if (!variant) return response.status(404).json({ success: false, message: "Variant not found" });
    response.json({ success: true, data: variant });
  } catch (error) { next(error); }
});

app.patch("/api/v1/admin/orders/:id/courier", requireAuth, requireRole("agent", "admin", "superadmin"), async (request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  const courierSchema = z.object({ provider: z.enum(["steadfast", "pathao", "redx", "mock"]), trackingId: z.string().min(3) });
  const parsed = courierSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ success: false, message: "Invalid courier details", errors: parsed.error.flatten() });
  try {
    const [order] = await db.update(orders).set({ courierProvider: parsed.data.provider, trackingId: parsed.data.trackingId, updatedAt: new Date() }).where(eq(orders.id, String(request.params.id))).returning();
    if (!order) return response.status(404).json({ success: false, message: "Order not found" });
    response.json({ success: true, data: order });
  } catch (error) { next(error); }
});

app.get("/api/v1/admin/export/orders.csv", requireAuth, requireRole("agent", "admin", "superadmin"), async (_request, response, next) => {
  if (!db) return next(new Error("DATABASE_URL is not configured"));
  try {
    const data = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(1000);
    const header = "order_no,status,payment_status,payment_method,subtotal,discount,shipping_fee,total,created_at";
    const rows = data.map((order) => [order.orderNo, order.status, order.paymentStatus, order.paymentMethod, order.subtotal, order.discount, order.shippingFee, order.total, order.createdAt.toISOString()].join(","));
    response.header("Content-Type", "text/csv").header("Content-Disposition", 'attachment; filename="orders.csv"').send([header, ...rows].join("\n"));
  } catch (error) { next(error); }
});

app.post("/api/v1/admin/upload/signature", requireAuth, requireRole("admin", "superadmin"), (_request, response) => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) return response.status(503).json({ success: false, message: "Cloudinary is not configured" });
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  const timestamp = Math.round(Date.now() / 1000);
  const folder = "hanootshop";
  const signature = cloudinary.utils.api_sign_request({ timestamp, folder }, apiSecret);
  response.json({ success: true, data: { timestamp, folder, signature, cloudName, apiKey } });
});

app.post("/api/v1/admin/revalidate", requireAuth, requireRole("admin", "superadmin"), async (request, response) => {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || request.body?.secret !== secret) return response.status(401).json({ success: false, message: "Invalid revalidation secret" });
  const clientUrl = process.env.CLIENT_URL ?? "http://localhost:3000";
  const paths = Array.isArray(request.body?.paths) ? request.body.paths as string[] : [];
  const results = await Promise.all(paths.map(async (path) => {
    try {
      const res = await fetch(`${clientUrl}/api/revalidate?secret=${encodeURIComponent(secret)}&path=${encodeURIComponent(path)}`);
      return { path, ok: res.ok };
    } catch {
      return { path, ok: false };
    }
  }));
  response.json({ success: true, data: results });
});

app.use((_request, response) => {
  response.status(404).json({
    success: false,
    message: "Route not found",
  });
});

app.use(errorHandler);
