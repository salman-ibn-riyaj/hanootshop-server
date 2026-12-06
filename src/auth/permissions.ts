import { createAccessControl } from "better-auth/plugins";

export const statement = {
  storefront: ["browse", "buy", "own"],
  reviews: ["read", "create", "approve", "hide", "delete"],
  orders: ["read", "status", "note", "cancel"],
  customers: ["read", "support"],
  catalog: ["create", "read", "update", "delete"],
  products: ["create", "read", "update", "delete", "stock"],
  coupons: ["create", "read", "update", "delete"],
  banners: ["create", "read", "update", "delete"],
  settings: ["read", "update"],
  staff: ["read", "assign", "promote", "demote", "ban"],
  audit: ["read"],
  danger: ["execute"],
} as const;

export const accessControl = createAccessControl(statement);

export const roles = {
  user: accessControl.newRole({
    storefront: ["browse", "buy", "own"],
  }),
  moderator: accessControl.newRole({
    storefront: ["browse", "buy", "own"],
    reviews: ["read", "approve", "hide", "delete"],
  }),
  agent: accessControl.newRole({
    storefront: ["browse", "buy", "own"],
    orders: ["read", "status", "note"],
    customers: ["read", "support"],
  }),
  admin: accessControl.newRole({
    storefront: ["browse", "buy", "own"],
    reviews: ["read", "approve", "hide", "delete"],
    orders: ["read", "status", "note", "cancel"],
    customers: ["read", "support"],
    catalog: ["create", "read", "update", "delete"],
    products: ["create", "read", "update", "delete", "stock"],
    coupons: ["create", "read", "update", "delete"],
    banners: ["create", "read", "update", "delete"],
    settings: ["read", "update"],
    staff: ["read", "assign"],
  }),
  superadmin: accessControl.newRole({
    storefront: ["browse", "buy", "own"],
    reviews: ["read", "create", "approve", "hide", "delete"],
    orders: ["read", "status", "note", "cancel"],
    customers: ["read", "support"],
    catalog: ["create", "read", "update", "delete"],
    products: ["create", "read", "update", "delete", "stock"],
    coupons: ["create", "read", "update", "delete"],
    banners: ["create", "read", "update", "delete"],
    settings: ["read", "update"],
    staff: ["read", "assign", "promote", "demote", "ban"],
    audit: ["read"],
    danger: ["execute"],
  }),
};

export type AppRole = keyof typeof roles;
