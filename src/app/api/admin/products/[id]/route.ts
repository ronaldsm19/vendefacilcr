import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Product } from "@/models/Product";
import { getSession, requireFeature } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { isStation } from "@/lib/station";
import { normalizeExtras } from "@/lib/pricing";
import { ensureExtrasMigrated } from "@/server/services/productExtras";
import { barcodeConflict, resolveBarcode } from "@/server/services/productBarcodes";
import { resolveProductSupply } from "@/server/services/suppliers";
import { serviceErrorResponse } from "@/lib/serviceResponse";
import { isSoldBy } from "@/lib/soldBy";
import { safeUpdate } from "@/lib/safeUpdate";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "productos");
  if (denied) return denied;

  const { id } = await params;
  await connectToDatabase();
  await ensureExtrasMigrated(session.tenantId);
  // Mismo criterio que el listado: sin permiso de edición, el costo no viaja.
  const product = await Product.findOne({ _id: id, tenantId: session.tenantId })
    .select(can(session, "productos:editar") ? "-toppings" : "-toppings -cost")
    .lean();
  if (!product) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ product });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  // La caja llega acá para ajustar precio, extras y disponibilidad; el resto es del dueño.
  const denied = requireFeature(session, "productos:ajustar");
  if (denied) return denied;
  const fullEdit = can(session, "productos:editar");

  const { id } = await params;
  await connectToDatabase();
  // Campos que el cuerpo nunca puede cambiar: el negocio dueño, la identidad, los toppings
  // obsoletos (reemplazados por extras) y cualquier operador ($set…), que antes pasaba de largo.
  // La etiqueta se guarda solo desde su editor (PUT .../label): así una ficha abierta desde antes
  // no pisa el formato que se acaba de armar.
  const body = safeUpdate(await request.json().catch(() => null), ["toppings", "label"]);

  if (body.station !== undefined && !isStation(body.station)) {
    return NextResponse.json({ error: "Estación inválida" }, { status: 400 });
  }
  if (body.soldBy !== undefined && !isSoldBy(body.soldBy)) {
    return NextResponse.json({ error: "El producto se vende por unidad, por kilo o a precio libre" }, { status: 400 });
  }

  // Sin permiso completo solo sobreviven estos tres. Se descarta el resto en vez de rechazar la
  // petición: la pantalla ya manda el producto entero y lo que importa es que un campo que la
  // caja no debería tocar no llegue a guardarse, aunque alguien arme la petición a mano.
  const AJUSTABLES = ["price", "extras", "available"];
  if (!fullEdit) {
    for (const campo of Object.keys(body)) {
      if (!AJUSTABLES.includes(campo)) delete body[campo];
    }
    if (body.available !== undefined) body.available = body.available === true;
  }
  if (body.extras !== undefined) {
    const extras = normalizeExtras(body.extras);
    if (!extras) {
      return NextResponse.json({ error: "Extras inválidos: cada uno necesita nombre y un precio de 0 o más" }, { status: 400 });
    }
    body.extras = extras;
  }
  // El código de barras no está entre los AJUSTABLES: sin permiso completo ya se descartó arriba.
  if (body.barcode !== undefined) {
    try {
      body.barcode = await resolveBarcode(session.tenantId, body.barcode, id);
    } catch (err) {
      return serviceErrorResponse(err);
    }
  }
  // Proveedor y forma de compra: igual que el código, sin permiso completo ya se descartaron arriba.
  if (body.supplierId !== undefined || body.purchaseMode !== undefined || body.rawMaterialId !== undefined || body.materialFactor !== undefined) {
    try {
      Object.assign(body, await resolveProductSupply(session.tenantId, body));
    } catch (err) {
      return serviceErrorResponse(err);
    }
  }

  let product;
  try {
    product = await Product.findOneAndUpdate(
      { _id: id, tenantId: session.tenantId },
      // Precio 0 solo se guarda en uno de precio libre ("sin sugerido"); en el resto se ignora.
      { ...body, price: body.price ? Number(body.price) : body.soldBy === "libre" && Number(body.price) === 0 ? 0 : undefined },
      { returnDocument: "after", runValidators: true }
    )
      // Igual que al leer: sin permiso completo el costo tampoco vuelve en la respuesta.
      .select(fullEdit ? "-toppings" : "-toppings -cost")
      .lean();
  } catch (err) {
    const conflict = barcodeConflict(err);
    if (conflict) return serviceErrorResponse(conflict);
    throw err;
  }

  if (!product) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ product });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "productos:editar");
  if (denied) return denied;

  const { id } = await params;
  await connectToDatabase();
  const { stock } = await request.json();
  if (typeof stock !== "number" || stock < 0)
    return NextResponse.json({ error: "Stock inválido" }, { status: 400 });
  const product = await Product.findOneAndUpdate({ _id: id, tenantId: session.tenantId }, { stock }, { new: true, runValidators: true }).lean();
  if (!product) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  return NextResponse.json({ product });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const denied = requireFeature(session, "productos:editar");
  if (denied) return denied;

  const { id } = await params;
  await connectToDatabase();
  await Product.deleteOne({ _id: id, tenantId: session.tenantId });
  return NextResponse.json({ ok: true });
}
