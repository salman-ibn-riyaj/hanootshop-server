const baseUrl = process.env.API_URL ?? "http://localhost:5000";

async function get(path: string) {
  const response = await fetch(`${baseUrl}${path}`);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${JSON.stringify(body)}`);
  return body as { success: boolean; data?: unknown; meta?: unknown };
}

async function main() {
  const health = await get("/api/v1/health");
  const database = await get("/api/v1/health/db");
  const products = await get("/api/v1/products?limit=3");
  const categories = await get("/api/v1/categories");
  const collections = await get("/api/v1/collections");
  const search = await get("/api/v1/search?q=football");

  if (!health.success || !database.success) throw new Error("Health check failed");
  if (!categories.success || !collections.success) throw new Error("Catalog discovery failed");
  if (!products.success || !search.success) throw new Error("Product/search endpoint failed");

  console.log(JSON.stringify({ health: true, database: true, categories: true, collections: true, products: true, search: true }));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
