import { and, eq, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { env } from "../config/env.js";
import { db as nullableDb } from "./client.js";
import {
  accounts,
  banners,
  brands,
  categories,
  collections,
  coupons,
  productAttributes,
  productCollections,
  productImages,
  productVariants,
  products,
  siteSettings,
  users,
} from "./schema/index.js";

const categorySeeds = [
  ["Electronics", "electronics"],
  ["Men's Fashion", "mens-fashion"],
  ["Women's Fashion", "womens-fashion"],
  ["Watches", "watches"],
  ["Home & Living", "home-living"],
  ["Beauty", "beauty"],
  ["Groceries", "groceries"],
  ["Sports", "sports"],
] as const;

const collectionSeeds = [
  ["New Arrivals", "new-arrivals", true],
  ["Eid Collection", "eid-collection", true],
  ["3-Piece Winter", "3-piece-winter", true],
  ["Smart Watches", "smart-watches", false],
  ["Best Sellers", "best-sellers", true],
  ["Flash Deals", "flash-deals", true],
] as const;

const brandSeeds = [
  ["Aarong", "aarong"],
  ["Sailor", "sailor"],
  ["Walton", "walton"],
  ["Xiaomi", "xiaomi"],
  ["Casio", "casio"],
  ["Ecstasy", "ecstasy"],
] as const;

const productSeeds = [
  ["Xiaomi Redmi Note 14", "xiaomi-redmi-note-14", "electronics", "xiaomi", "Xiaomi", "৳24,990", 24990],
  ["Walton Smart TV 43 Inch", "walton-smart-tv-43-inch", "electronics", "walton", "Walton", "৳44,500", 44500],
  ["Samsung Galaxy A36", "samsung-galaxy-a36", "electronics", "samsung", "Samsung", "৳39,999", 39999],
  ["Wireless Bluetooth Headphones", "wireless-bluetooth-headphones", "electronics", "xiaomi", "Xiaomi", "৳1,899", 1899],
  ["Portable Bluetooth Speaker", "portable-bluetooth-speaker", "electronics", "xiaomi", "Xiaomi", "৳2,499", 2499],
  ["Fast Charging Power Bank", "fast-charging-power-bank", "electronics", "xiaomi", "Xiaomi", "৳2,199", 2199],
  ["Casio Classic Watch", "casio-classic-watch", "watches", "casio", "Casio", "৳6,750", 6750],
  ["Smart Fitness Watch", "smart-fitness-watch", "watches", "xiaomi", "Xiaomi", "৳3,950", 3950],
  ["Luxury Leather Watch", "luxury-leather-watch", "watches", "casio", "Casio", "৳8,500", 8500],
  ["Digital Sports Watch", "digital-sports-watch", "watches", "casio", "Casio", "৳4,200", 4200],
  ["Premium Men's Panjabi", "premium-mens-panjabi", "mens-fashion", "aarong", "Aarong", "৳2,790", 2790],
  ["Embroidered Cotton Panjabi", "embroidered-cotton-panjabi", "mens-fashion", "ecstasy", "Ecstasy", "৳2,290", 2290],
  ["Classic Linen Shirt", "classic-linen-shirt", "mens-fashion", "sailor", "Sailor", "৳1,850", 1850],
  ["Slim Fit Formal Shirt", "slim-fit-formal-shirt", "mens-fashion", "sailor", "Sailor", "৳1,650", 1650],
  ["Men's Denim Jeans", "mens-denim-jeans", "mens-fashion", "ecstasy", "Ecstasy", "৳1,990", 1990],
  ["Premium Polo T-Shirt", "premium-polo-t-shirt", "mens-fashion", "ecstasy", "Ecstasy", "৳1,250", 1250],
  ["Cotton Kurta Set", "cotton-kurta-set", "mens-fashion", "aarong", "Aarong", "৳3,250", 3250],
  ["Men's Formal Blazer", "mens-formal-blazer", "mens-fashion", "sailor", "Sailor", "৳5,900", 5900],
  ["Designer 3-Piece Dress", "designer-3-piece-dress", "womens-fashion", "aarong", "Aarong", "৳3,750", 3750],
  ["Winter Cotton 3-Piece", "winter-cotton-3-piece", "womens-fashion", "aarong", "Aarong", "৳3,290", 3290],
  ["Embroidered Silk Sharee", "embroidered-silk-sharee", "womens-fashion", "aarong", "Aarong", "৳8,900", 8900],
  ["Printed Lawn 3-Piece", "printed-lawn-3-piece", "womens-fashion", "aarong", "Aarong", "৳2,650", 2650],
  ["Women's Designer Kurti", "womens-designer-kurti", "womens-fashion", "ecstasy", "Ecstasy", "৳1,850", 1850],
  ["Premium Hijab Collection", "premium-hijab-collection", "womens-fashion", "aarong", "Aarong", "৳1,100", 1100],
  ["Women's Handbag", "womens-handbag", "womens-fashion", "ecstasy", "Ecstasy", "৳2,200", 2200],
  ["Ceramic Dinner Set", "ceramic-dinner-set", "home-living", "aarong", "Aarong", "৳4,500", 4500],
  ["LED Table Lamp", "led-table-lamp", "home-living", "walton", "Walton", "৳1,490", 1490],
  ["Cotton Bedsheet Set", "cotton-bedsheet-set", "home-living", "aarong", "Aarong", "৳2,750", 2750],
  ["Decorative Cushion Cover", "decorative-cushion-cover", "home-living", "aarong", "Aarong", "৳890", 890],
  ["Stainless Steel Kettle", "stainless-steel-kettle", "home-living", "walton", "Walton", "৳2,350", 2350],
  ["Skincare Gift Set", "skincare-gift-set", "beauty", "aarong", "Aarong", "৳1,600", 1600],
  ["Natural Hair Oil", "natural-hair-oil", "beauty", "aarong", "Aarong", "৳450", 450],
  ["Premium Perfume", "premium-perfume", "beauty", "aarong", "Aarong", "৳2,900", 2900],
  ["Organic Honey", "organic-honey", "groceries", "aarong", "Aarong", "৳750", 750],
  ["Premium Basmati Rice", "premium-basmati-rice", "groceries", "aarong", "Aarong", "৳1,350", 1350],
  ["Mixed Dry Fruits", "mixed-dry-fruits", "groceries", "aarong", "Aarong", "৳1,850", 1850],
  ["Running Shoes", "running-shoes", "sports", "ecstasy", "Ecstasy", "৳2,950", 2950],
  ["Yoga Mat", "yoga-mat", "sports", "ecstasy", "Ecstasy", "৳1,450", 1450],
  ["Cricket Bat", "cricket-bat", "sports", "ecstasy", "Ecstasy", "৳3,800", 3800],
  ["Football Size 5", "football-size-5", "sports", "ecstasy", "Ecstasy", "৳1,250", 1250],
] as const;

async function seed() {
  const database = nullableDb;
  if (!database) {
    throw new Error("DATABASE_URL is required to run the seed");
  }

  await database.execute(sql`create extension if not exists pg_trgm`);

  if (env.SUPERADMIN_EMAIL) {
    const [superadmin] = await database
      .insert(users)
      .values({ name: "Super Admin", email: env.SUPERADMIN_EMAIL, role: "superadmin", emailVerified: true })
      .onConflictDoUpdate({ target: users.email, set: { role: "superadmin", emailVerified: true, updatedAt: new Date() } })
      .returning({ id: users.id });

    if (env.SUPERADMIN_PASSWORD) {
      const passwordHash = await hashPassword(env.SUPERADMIN_PASSWORD);
      const [credentialAccount] = await database
        .select()
        .from(accounts)
        .where(and(eq(accounts.userId, superadmin.id), eq(accounts.providerId, "credential")))
        .limit(1);

      if (credentialAccount) {
        await database
          .update(accounts)
          .set({ accountId: superadmin.id, password: passwordHash, updatedAt: new Date() })
          .where(eq(accounts.id, credentialAccount.id));
      } else {
        await database.insert(accounts).values({
          accountId: superadmin.id,
          providerId: "credential",
          userId: superadmin.id,
          password: passwordHash,
        });
      }
    }
  }

  for (const [name, slug] of categorySeeds) {
    await database.insert(categories).values({ name, slug }).onConflictDoUpdate({
      target: categories.slug,
      set: { name, updatedAt: new Date() },
    });
  }

  for (const [name, slug] of brandSeeds) {
    await database.insert(brands).values({ name, slug, logo: null }).onConflictDoUpdate({
      target: brands.slug,
      set: { name, updatedAt: new Date() },
    });
  }

  const collectionRows = [];
  for (const [name, slug, isFeatured] of collectionSeeds) {
    collectionRows.push({
      name,
      slug,
      description: `${name} products selected for Hanoot Shop.`,
      isFeatured,
    });
  }
  await database.insert(collections).values(collectionRows).onConflictDoNothing();

  const categoryRows = await database.select({ id: categories.id, slug: categories.slug }).from(categories);
  const brandRows = await database.select({ id: brands.id, slug: brands.slug }).from(brands);
  const collectionRowsFromDb = await database.select({ id: collections.id, slug: collections.slug }).from(collections);
  const categoryMap = new Map(categoryRows.map((row) => [row.slug, row.id]));
  const brandMap = new Map(brandRows.map((row) => [row.slug, row.id]));
  const collectionMap = new Map(collectionRowsFromDb.map((row) => [row.slug, row.id]));

  for (let index = 0; index < productSeeds.length; index += 1) {
    const [name, slug, categorySlug, brandSlug, brandName, , price] = productSeeds[index];
    const categoryId = categoryMap.get(categorySlug);
    const brandId = brandMap.get(brandSlug);
    const basePrice = (price * (index % 5 === 0 ? 1.12 : 1)).toFixed(2);
    const salePrice = index % 3 === 0 ? price.toFixed(2) : null;
    const sku = `HAN-${slug.slice(0, 12).toUpperCase()}-${String(index + 1).padStart(3, "0")}`;

    const [product] = await database
      .insert(products)
      .values({
        name,
        slug,
        shortDescription: `Quality ${name.toLowerCase()} from ${brandName}, available across Bangladesh.`,
        description: `## ${name}\n\nPremium quality and carefully selected for everyday use in Bangladesh. Cash on Delivery available.`,
        categoryId: categoryId ?? null,
        brandId: brandId ?? null,
        basePrice,
        salePrice,
        sku,
        status: "active",
        isFeatured: index < 12,
        isNew: index >= 20,
        tags: [categorySlug, brandSlug, "bangladesh"],
        metaTitle: `${name} | Hanoot Shop`,
        metaDescription: `Buy ${name} online in Bangladesh at the best price from Hanoot Shop.`,
      })
      .onConflictDoUpdate({
        target: products.slug,
        set: { name, basePrice, salePrice, categoryId: categoryId ?? null, brandId: brandId ?? null, updatedAt: new Date() },
      })
      .returning({ id: products.id });

    await database.insert(productVariants).values({
      productId: product.id,
      sku: `${sku}-STD`,
      size: "Standard",
      color: index % 2 === 0 ? "Original" : "Mixed",
      stock: 5 + (index % 20),
    }).onConflictDoNothing();

    await database.insert(productImages).values({
      productId: product.id,
      url: `https://placehold.co/800x800/f4f4f5/18181b?text=${encodeURIComponent(name)}`,
      alt: name,
      sortOrder: 0,
    }).onConflictDoNothing();

    await database.insert(productAttributes).values({
      productId: product.id,
      key: "Brand",
      value: brandName,
    }).onConflictDoNothing();

    const collectionSlug = index < 10 ? "new-arrivals" : index % 4 === 0 ? "eid-collection" : "best-sellers";
    const collectionId = collectionMap.get(collectionSlug);
    if (collectionId) {
      await database.insert(productCollections).values({ productId: product.id, collectionId }).onConflictDoNothing();
    }
  }

  await database.insert(banners).values([
    { title: "Eid Collection", image: "https://placehold.co/1600x600/f97316/ffffff?text=Eid+Collection", link: "/collection/eid-collection", position: "hero", sortOrder: 1 },
    { title: "New Technology", image: "https://placehold.co/1600x600/1d4ed8/ffffff?text=New+Technology", link: "/category/electronics", position: "hero", sortOrder: 2 },
  ]).onConflictDoNothing();

  await database.insert(coupons).values([
    { code: "WELCOME10", type: "percent", value: "10", minOrder: "1000", maxDiscount: "500", usageLimit: 1000, isActive: true },
    { code: "FLAT200", type: "fixed", value: "200", minOrder: "3000", usageLimit: 500, isActive: true },
  ]).onConflictDoNothing();

  await database.insert(siteSettings).values([
    { key: "store_name", value: "Hanoot Shop" },
    { key: "shipping_inside_dhaka", value: { fee: 60, freeAbove: 3000 } },
    { key: "shipping_outside_dhaka", value: { fee: 120, freeAbove: 5000 } },
  ]).onConflictDoNothing();

  await database.execute(sql`
    create index if not exists products_name_trgm_idx
    on products using gin (name gin_trgm_ops)
  `);
  await database.execute(sql`
    create index if not exists products_slug_trgm_idx
    on products using gin (slug gin_trgm_ops)
  `);

  console.log(`Seed complete: ${categorySeeds.length} categories, ${collectionSeeds.length} collections, ${productSeeds.length} products.`);
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
