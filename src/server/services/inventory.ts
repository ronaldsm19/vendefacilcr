import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Product } from "@/models/Product";
import { Supplier } from "@/models/Supplier";
import { RawMaterial } from "@/models/RawMaterial";
import { inventoryValues } from "@/lib/supplierDelivery";
import { isPurchaseMode, type PurchaseMode } from "@/lib/purchaseMode";
import { supplyStatsByProduct } from "@/server/services/supplierDeliveries";

export interface InventoryRow {
  _id: string;
  name: string;
  category: string;
  soldBy: string;
  price: number;
  cost: number;
  stock: number;
  sold: number;
  available: boolean;
  supplierId: string;
  supplierName: string;
  purchaseMode: PurchaseMode | "";
  /** Material vinculado (solo si el plan incluye materiales). */
  material: { _id: string; name: string; unit: string; factor: number } | null;
  lastDelivery: string | null;
  debt: number;
  stockCost: number;
  potentialSale: number;
  potentialProfit: number;
}

export interface InventoryData {
  rows: InventoryRow[];
  /** El plan incluye proveedores: hay última entrega y deuda. */
  supply: boolean;
  /** El plan incluye materiales: se puede pasar a materia prima. */
  materials: boolean;
}

interface ProductLean {
  _id: mongoose.Types.ObjectId;
  name: string;
  category?: string;
  soldBy?: string;
  price?: number;
  cost?: number;
  stock?: number;
  sold?: number;
  available?: boolean;
  supplierId?: string;
  purchaseMode?: string;
  rawMaterialId?: string;
  materialFactor?: number;
}

export async function loadInventory(tenantId: string, allow: { supply: boolean; materials: boolean }): Promise<InventoryData> {
  await connectToDatabase();
  const [products, suppliers, materials, stats] = await Promise.all([
    Product.find({ tenantId })
      .select("name category soldBy price cost stock sold available supplierId purchaseMode rawMaterialId materialFactor")
      .sort({ name: 1 })
      .lean<ProductLean[]>(),
    allow.supply ? Supplier.find({ tenantId }).select("name").lean<{ _id: mongoose.Types.ObjectId; name: string }[]>() : [],
    allow.materials ? RawMaterial.find({ tenantId }).select("name unit").lean<{ _id: mongoose.Types.ObjectId; name: string; unit: string }[]>() : [],
    allow.supply ? supplyStatsByProduct(tenantId) : {},
  ]);
  const supplierName = new Map(suppliers.map((s) => [String(s._id), s.name]));
  const materialById = new Map(materials.map((m) => [String(m._id), m]));

  const rows = products.map((p): InventoryRow => {
    const id = String(p._id);
    const m = p.rawMaterialId ? materialById.get(p.rawMaterialId) : undefined;
    const stat = (stats as Record<string, { lastDelivery: string | null; debt: number }>)[id];
    const stock = p.stock ?? 0;
    return {
      _id: id,
      name: p.name,
      category: p.category ?? "",
      soldBy: p.soldBy ?? "unidad",
      price: p.price ?? 0,
      cost: p.cost ?? 0,
      stock,
      sold: p.sold ?? 0,
      available: p.available !== false,
      supplierId: allow.supply ? p.supplierId ?? "" : "",
      supplierName: allow.supply && p.supplierId ? supplierName.get(p.supplierId) ?? "" : "",
      purchaseMode: isPurchaseMode(p.purchaseMode) ? p.purchaseMode : "",
      material: m ? { _id: String(m._id), name: m.name, unit: m.unit, factor: p.materialFactor && p.materialFactor > 0 ? p.materialFactor : 1 } : null,
      lastDelivery: stat?.lastDelivery ?? null,
      debt: stat?.debt ?? 0,
      ...inventoryValues(stock, p.cost ?? 0, p.price ?? 0),
    };
  });
  return { rows, supply: allow.supply, materials: allow.materials };
}
