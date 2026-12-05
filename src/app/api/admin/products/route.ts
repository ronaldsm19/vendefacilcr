import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Product } from "@/models/Product";
import { getSession, requireFeature } from "@/lib/auth";
import { requireProductRoom } from "@/lib/plan";
import { can } from "@/lib/permissions";
import { effectiveStation, isStation } from "@/lib/station";
import { normalizeExtras } from "@/lib/pricing";
import { ensureExtrasMigrated } from "@/server/services/productExtras";
import { barcodeConflict, resolveBarcode } from "@/server/services/productBarcodes";
import { resolveProductSupply } from "@/server/services/suppliers";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { isSoldBy } from "@/lib/soldBy";

export async function GET(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "productos");
  if (denied) return denied;

  await connectToDatabase();
  await ensureExtrasMigrated(session.tenantId);
  // El costo es el margen del negocio y no lo muestra ninguna pantalla del personal; solo lo usa
  // Recetas, que es del dueño. Quien no puede editar productos tampoco se lo lleva en la
  // respuesta: si no, bastaría abrir las herramientas del navegador para ver cuánto se gana.
  const hideCost = !can(session, "productos:editar");
  const raw = await Product.find({ tenantId: session.tenantId })
    .select(hideCost ? "-toppings -cost" : "-toppings")
    .sort({ createdAt: -1 })
    .lean() as Array<Record<string, unknown>>;
  const products = raw.map((p) => ({
    ...p,
    extras: normalizeExtras(p.extras) ?? [],
    station: effectiveStation(p as { station?: string; menuSection?: string }),
    stationAssigned: typeof p.station === "string",
  }));
  return NextResponse.json({ products });
}

export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "productos:editar");
  if (denied) return denied;
  const full = await requireProductRoom(session.tenantId, 1);
  if (full) return full;

  await connectToDatabase();
  const body = await request.json();

  const { name, description, price, cost, image, images, category, menuSection, station, available, featured, delivery, deliveryNote, stock, soldBy, noService } = body;
  if (soldBy !== undefined && !isSoldBy(soldBy)) {
    return NextResponse.json({ error: "El producto se vende por unidad, por kilo o a precio libre" }, { status: 400 });
  }
  // Un producto de precio libre puede no tener precio sugerido (0).
  if (!name || (!price && soldBy !== "libre") || !category) {
    return NextResponse.json({ error: "Faltan campos requeridos (nombre, precio, categoría)" }, { status: 400 });
  }
  if (station !== undefined && !isStation(station)) {
    return NextResponse.json({ error: "Estación inválida" }, { status: 400 });
  }
  const extras = normalizeExtras(body.extras);
  if (!extras) {
    return NextResponse.json({ error: "Extras inválidos: cada uno necesita nombre y un precio de 0 o más" }, { status: 400 });
  }
  let barcode: string;
  let supply: Awaited<ReturnType<typeof resolveProductSupply>>;
  try {
    barcode = await resolveBarcode(session.tenantId, body.barcode);
    supply = await resolveProductSupply(session.tenantId, body);
  } catch (err) {
    return serviceErrorResponse(err);
  }

  const product = await Product.create({
    tenantId: session.tenantId,
    name, description,
    soldBy: soldBy ?? "unidad",
    price: Number(price) || 0,
    cost:  cost !== undefined ? Number(cost) : 0,
    extras,
    image,
    images: images ?? [],
    category,
    menuSection: menuSection ?? "panaderia",
    station: isStation(station) ? station : "cocina",
    available: available ?? true,
    featured: featured ?? false,
    delivery: delivery ?? false,
    noService: noService === true,
    supplierId: supply.supplierId ?? "",
    purchaseMode: supply.purchaseMode ?? "",
    rawMaterialId: supply.rawMaterialId ?? "",
    materialFactor: supply.materialFactor ?? 1,
    deliveryNote: deliveryNote ?? "",
    stock: typeof stock === "number" ? stock : 0,
    barcode,
  }).catch((err: unknown) => {
    const conflict = barcodeConflict(err);
    if (conflict) return conflict;
    throw err;
  });
  if (product instanceof Error) return serviceErrorResponse(product);

  return NextResponse.json({ product }, { status: 201 });
}
