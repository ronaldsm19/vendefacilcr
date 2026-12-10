import nodemailer from "nodemailer";
import { VF_LOGO_BASE64 } from "@/lib/vf-logo";
import { ENNEA_EMAIL } from "@/lib/contacto";

const LOGO_CID = "vflogo";

/** URL pública base del sitio (sin slash final). */
export function getBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://vendefacilcr.vercel.app").replace(/\/$/, "");
}

// ── Transporter perezoso ──────────────────────────────────────────
let transporter: nodemailer.Transporter | null = null;

/**
 * Una variable de entorno sin espacios ni saltos de línea de más: al pegar una clave en Vercel es
 * fácil arrastrar uno, y con eso el servidor de correo rechaza la contraseña.
 */
const env = (name: string) => (process.env[name] ?? "").trim();

function getTransporter(): nodemailer.Transporter | null {
  const host = env("SMTP_HOST");
  const user = env("SMTP_USER");
  const pass = env("SMTP_PASS");
  if (!host || !user || !pass) return null;
  const port = Number(env("SMTP_PORT") || 587);

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host,
      port,
      // 465 es TLS directo; 587 (y los demás) negocian STARTTLS.
      secure: port === 465,
      auth: { user, pass },
    });
  }
  return transporter;
}

/**
 * El remitente: "Ennea <hola@enneacr.com>". SMTP_FROM es la dirección (con un servicio de envío y
 * dominio propio, como Resend, el usuario SMTP es fijo y no sirve de remitente); sin ella, el usuario
 * SMTP (Gmail). Si SMTP_FROM ya trae un nombre ("Ennea <...>"), ese es el nombre por defecto.
 */
function senderAddress(): { name: string; address: string } | null {
  const from = env("SMTP_FROM") || env("SMTP_USER");
  const named = from.match(/^"?([^"<]*?)"?\s*<([^>]+)>$/);
  if (named) return { name: named[1].trim() || "Ennea", address: named[2].trim() };
  return from.includes("@") ? { name: "Ennea", address: from } : null;
}

/**
 * Envía un correo. NUNCA lanza: si SMTP no está configurado o falla, se
 * registra el error y se retorna { ok: false } sin romper la operación principal.
 */
export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export async function sendMail({
  to,
  cc,
  subject,
  html,
  attachments = [],
  replyTo,
  fromName,
}: {
  to: string;
  cc?: string[];
  subject: string;
  html: string;
  /** Archivos adjuntos (por ejemplo el PDF de un comprobante). El logo va siempre aparte. */
  attachments?: MailAttachment[];
  /** A quién le llega la respuesta, por ejemplo el correo del negocio y no el de Ennea. */
  replyTo?: string;
  /** Nombre visible del remitente (por defecto "Ennea"); la dirección sigue siendo la de SMTP_FROM. */
  fromName?: string;
}): Promise<{ ok: boolean; error?: string }> {
  // Para probar en desarrollo sin mandar correos de verdad (nunca se define en producción).
  if (process.env.EMAIL_DRY_RUN === "1") {
    const files = attachments.map((a) => `${a.filename} (${a.content.length} B)`).join(", ");
    console.log(
      `[email] (sin envío) de="${fromName ?? "Ennea"}" para=${to}${cc?.length ? ` cc=${cc.join(",")}` : ""}` +
      `${replyTo ? ` responder-a=${replyTo}` : ""} asunto="${subject}"${files ? ` adjuntos=${files}` : ""}`
    );
    return { ok: true };
  }
  const tx = getTransporter();
  if (!tx) {
    console.warn("[email] SMTP no configurado (faltan SMTP_HOST/SMTP_USER/SMTP_PASS); correo no enviado:", subject);
    return { ok: false, error: "SMTP no configurado (faltan variables SMTP_*)" };
  }
  const from = senderAddress();
  if (!from) {
    console.warn("[email] Falta SMTP_FROM (el usuario SMTP no es una dirección de correo); correo no enviado:", subject);
    return { ok: false, error: "Falta SMTP_FROM: la dirección que envía los correos" };
  }
  try {
    // El nombre visible puede traer comas o comillas (el de un negocio): nodemailer lo cita solo.
    await tx.sendMail({
      from: { name: fromName ?? from.name, address: from.address },
      // enneacr.com no tiene buzón: si alguien responde, la respuesta llega al correo que pidió quien
      // envía (el del negocio, en una factura) o al de Ennea.
      replyTo: replyTo || env("SMTP_REPLY_TO") || ENNEA_EMAIL,
      to,
      ...(cc?.length ? { cc } : {}),
      subject,
      html,
      attachments: [
        // Logo embebido inline (CID) — no depende de un host externo
        {
          filename: "ennea.png",
          content: Buffer.from(VF_LOGO_BASE64, "base64"),
          cid: LOGO_CID,
          contentType: "image/png",
        },
        ...attachments,
      ],
    });
    return { ok: true };
  } catch (error) {
    console.error("[email] Error enviando correo:", subject, error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// ── Plantillas HTML de marca ──────────────────────────────────────

// Marca Ennea (no la del negocio): azul noche con la campana de servicio en latón. Los enlaces van en
// latón oscuro, que se lee bien sobre blanco.
const BRAND_GRADIENT = "#15223B";
const BRAND_PURPLE = "#7A5E1C";

/** Envoltura común: header con degradado + logo, cuerpo y footer. */
function layout(title: string, bodyHtml: string): string {
  const logo = `cid:${LOGO_CID}`;
  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#EEF1F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF1F5;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(21,34,59,0.08);">
        <tr>
          <td style="background:${BRAND_GRADIENT};padding:32px 32px 28px;text-align:center;">
            <img src="${logo}" alt="Ennea" width="56" height="56" style="display:inline-block;border-radius:14px;" />
            <h1 style="margin:14px 0 0;color:#ffffff;font-size:22px;font-weight:700;">${title}</h1>
          </td>
        </tr>
        <tr><td style="padding:32px;color:#15223B;font-size:15px;line-height:1.6;">${bodyHtml}</td></tr>
        <tr>
          <td style="padding:20px 32px 28px;border-top:1px solid #E3E6EC;text-align:center;color:#15223B80;font-size:12px;">
            Ennea — Comandas, caja y números de tu negocio en un solo lugar.<br/>
            <a href="${getBaseUrl()}" style="color:${BRAND_PURPLE};text-decoration:none;">${getBaseUrl().replace(/^https?:\/\//, "")}</a>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function linkRow(label: string, url: string): string {
  return `<div style="margin:0 0 14px;">
    <p style="margin:0 0 2px;font-size:13px;color:#15223B99;">${label}</p>
    <a href="${url}" style="color:${BRAND_PURPLE};font-weight:600;text-decoration:none;word-break:break-all;">${url}</a>
  </div>`;
}

export function welcomeEmailHtml({
  name,
  slug,
  email,
  tempPassword,
}: {
  name: string;
  slug: string;
  email: string;
  tempPassword: string;
}): string {
  const base = getBaseUrl();
  const body = `
    <p style="margin:0 0 16px;">¡Hola <strong>${name}</strong>! 🎉</p>
    <p style="margin:0 0 20px;">Tu negocio ya está listo en Ennea. Acá están tus accesos:</p>

    ${linkRow("Tu página de ventas / pedidos:", `${base}/${slug}`)}
    ${linkRow("Tu menú:", `${base}/${slug}/menu`)}
    ${linkRow("Panel de administración:", `${base}/${slug}/admin/login`)}

    <div style="margin:24px 0;padding:18px 20px;background:#F5F3FF;border:1px solid #DDD6FE;border-radius:12px;">
      <p style="margin:0 0 8px;font-size:13px;color:#15223B99;">Usuario (correo)</p>
      <p style="margin:0 0 16px;font-size:15px;font-weight:600;color:#15223B;">${email}</p>
      <p style="margin:0 0 8px;font-size:13px;color:#15223B99;">Contraseña temporal</p>
      <p style="margin:0;font-size:20px;font-weight:700;letter-spacing:1px;color:${BRAND_PURPLE};font-family:monospace;">${tempPassword}</p>
    </div>

    <p style="margin:0;font-size:13px;color:#15223B99;">
      🔒 Por seguridad, ingresá al panel y <strong>actualizá tu contraseña</strong> desde la sección
      <em>Perfil</em> en tu primera sesión.
    </p>`;
  return layout("Te damos la bienvenida a Ennea", body);
}

/** Escapa texto que viene de afuera (mensajes de error, nombres) antes de meterlo en el HTML del correo. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface AlertEmailSection {
  heading: string;
  /** Cada fila: texto a la izquierda y cifra a la derecha. Ya escapados. */
  rows: { label: string; value: string }[];
}

/** Correo de alerta de errores para el superadmin. Los textos de las secciones ya vienen escapados. */
export function errorAlertEmailHtml({
  title,
  intro,
  sections,
  panelUrl,
}: {
  title: string;
  intro: string;
  sections: AlertEmailSection[];
  panelUrl: string;
}): string {
  const blocks = sections
    .filter((s) => s.rows.length)
    .map((s) => `
      <p style="margin:24px 0 8px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#15223B99;">${s.heading}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        ${s.rows.map((r) => `
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #E3E6EC;font-size:14px;color:#15223B;">${r.label}</td>
            <td style="padding:8px 0 8px 12px;border-bottom:1px solid #E3E6EC;font-size:14px;font-weight:700;color:#15223B;text-align:right;white-space:nowrap;">${r.value}</td>
          </tr>`).join("")}
      </table>`)
    .join("");
  const body = `
    <p style="margin:0 0 8px;">${intro}</p>
    ${blocks}
    <p style="margin:28px 0 0;text-align:center;">
      <a href="${panelUrl}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:${BRAND_GRADIENT};color:#ffffff;font-weight:700;text-decoration:none;">Ver el panel de errores</a>
    </p>`;
  return layout(title, body);
}

export interface BillingEmailPayment {
  sinpeNumber: string;
  sinpeName: string;
  iban: string;
  ibanName: string;
  whatsapp: string;
  notes: string;
}

/**
 * Correo de cobro al dueño de un negocio: recordatorio, vencimiento, suspensión o fin del periodo
 * sin costo. Los textos que vienen de afuera (nombres, etiquetas, instrucciones) se escapan acá.
 */
export function billingEmailHtml({
  title,
  intro,
  rows,
  totalLabel,
  totalValue,
  note,
  payment,
  panelUrl,
}: {
  title: string;
  /** HTML ya armado con datos escapados. */
  intro: string;
  /** Filas del detalle (texto plano: se escapan acá). */
  rows: { label: string; value: string; muted?: boolean }[];
  totalLabel: string;
  totalValue: string;
  /** HTML ya armado con datos escapados. */
  note?: string;
  payment: BillingEmailPayment | null;
  panelUrl: string;
}): string {
  const detail = rows.map((r) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #E3E6EC;font-size:14px;color:${r.muted ? "#15223B99" : "#15223B"};">${escapeHtml(r.label)}</td>
        <td style="padding:8px 0 8px 12px;border-bottom:1px solid #E3E6EC;font-size:14px;color:${r.muted ? "#15223B99" : "#15223B"};text-align:right;white-space:nowrap;">${escapeHtml(r.value)}</td>
      </tr>`).join("");

  const p = payment;
  const lines: string[] = [];
  if (p?.sinpeNumber) lines.push(`<strong>SINPE Móvil:</strong> ${escapeHtml(p.sinpeNumber)}${p.sinpeName ? ` (${escapeHtml(p.sinpeName)})` : ""}`);
  if (p?.iban) lines.push(`<strong>IBAN:</strong> ${escapeHtml(p.iban)}${p.ibanName ? ` (${escapeHtml(p.ibanName)})` : ""}`);
  if (p?.notes) lines.push(escapeHtml(p.notes).replace(/\n/g, "<br/>"));
  const wa = (p?.whatsapp ?? "").replace(/\D/g, "");
  if (wa) lines.push(`Mandá el comprobante por WhatsApp al <a href="https://wa.me/${wa}" style="color:${BRAND_PURPLE};font-weight:600;text-decoration:none;">${escapeHtml(p!.whatsapp)}</a>.`);
  const howToPay = lines.length
    ? `<div style="margin:24px 0 0;padding:16px 18px;background:#F5F3FF;border:1px solid #DDD6FE;border-radius:12px;">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#15223B99;">CÓMO PAGAR</p>
        ${lines.map((l) => `<p style="margin:0 0 6px;font-size:14px;color:#15223B;">${l}</p>`).join("")}
      </div>`
    : `<p style="margin:24px 0 0;font-size:14px;color:#15223B;">Para coordinar el pago, contactá a Ennea.</p>`;

  const body = `
    <p style="margin:0 0 16px;">${intro}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      ${detail}
      <tr>
        <td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#15223B;">${escapeHtml(totalLabel)}</td>
        <td style="padding:12px 0 0 12px;font-size:18px;font-weight:700;color:#15223B;text-align:right;white-space:nowrap;">${escapeHtml(totalValue)}</td>
      </tr>
    </table>
    ${note ? `<p style="margin:20px 0 0;font-size:14px;color:#15223B;">${note}</p>` : ""}
    ${payment ? howToPay : ""}
    <p style="margin:28px 0 0;text-align:center;">
      <a href="${panelUrl}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:${BRAND_GRADIENT};color:#ffffff;font-weight:700;text-decoration:none;">Ir a mi panel</a>
    </p>`;
  return layout(title, body);
}

/**
 * Aviso al superadmin: un negocio subió el comprobante de su mensualidad. No lleva la imagen (tiene
 * datos bancarios y el enlace firmado vencería): se ve en Pagos, con sesión.
 */
export function proofSubmittedEmailHtml({
  tenantName,
  period,
  rows,
  reviewUrl,
  approveUrl,
  rejectUrl,
  linkDays,
}: {
  tenantName: string;
  period: string;
  /** Filas del detalle (texto plano: se escapan acá). */
  rows: { label: string; value: string }[];
  reviewUrl: string;
  /** Enlaces firmados para aprobar o rechazar sin entrar al panel (piden confirmar). */
  approveUrl?: string;
  rejectUrl?: string;
  linkDays?: number;
}): string {
  const detail = rows.map((r) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #E3E6EC;font-size:14px;color:#15223B99;">${escapeHtml(r.label)}</td>
        <td style="padding:8px 0 8px 12px;border-bottom:1px solid #E3E6EC;font-size:14px;color:#15223B;text-align:right;">${escapeHtml(r.value)}</td>
      </tr>`).join("");
  const body = `
    <p style="margin:0 0 16px;"><strong>${escapeHtml(tenantName)}</strong> subió el comprobante de su mensualidad de <strong>${escapeHtml(period)}</strong>.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${detail}</table>
    ${approveUrl && rejectUrl ? `
    <p style="margin:28px 0 0;text-align:center;">
      <a href="${approveUrl}" style="display:inline-block;margin:4px;padding:12px 22px;border-radius:999px;background:#047857;color:#ffffff;font-weight:700;text-decoration:none;">Ver y aprobar el pago</a>
      <a href="${rejectUrl}" style="display:inline-block;margin:4px;padding:12px 22px;border-radius:999px;background:#ffffff;border:1px solid #B91C1C;color:#B91C1C;font-weight:700;text-decoration:none;">Rechazar</a>
    </p>
    <p style="margin:12px 0 0;text-align:center;font-size:12px;color:#15223B99;">
      Se abre el comprobante y te pide confirmar. Los botones sirven ${linkDays ?? 7} días y solo mientras este comprobante siga sin revisar.
    </p>
    <p style="margin:16px 0 0;text-align:center;font-size:13px;">
      <a href="${reviewUrl}" style="color:#15223B;">Revisarlo en el panel</a>
    </p>` : `
    <p style="margin:28px 0 0;text-align:center;">
      <a href="${reviewUrl}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:${BRAND_GRADIENT};color:#ffffff;font-weight:700;text-decoration:none;">Revisar el comprobante</a>
    </p>`}`;
  return layout("Comprobante por revisar", body);
}

export function passwordChangedEmailHtml({ name }: { name: string }): string {
  const body = `
    <p style="margin:0 0 16px;">Hola <strong>${name}</strong>,</p>
    <p style="margin:0 0 16px;">
      Te confirmamos que la contraseña de tu panel de administración fue
      <strong>cambiada correctamente</strong>. ✅
    </p>
    <p style="margin:0;font-size:13px;color:#15223B99;">
      Si no realizaste este cambio, contactá de inmediato a Ennea.
    </p>`;
  return layout("Contraseña actualizada", body);
}

/**
 * Correo al cliente con el comprobante de venta en PDF. Lo firma el negocio (el correo sale a su
 * nombre "vía Ennea" y las respuestas le llegan a él); el pie lo deja claro: no es factura electrónica.
 */
export function saleReceiptEmailHtml({
  businessName,
  customerName,
  receiptLabel,
  dateLabel,
  totalLabel,
  businessContact,
}: {
  businessName: string;
  customerName: string;
  receiptLabel: string;
  dateLabel: string;
  totalLabel: string;
  /** Teléfono o correo del negocio, ya armado en una línea. Puede ir vacío. */
  businessContact: string;
}): string {
  const rows = [
    { label: "Comprobante", value: receiptLabel },
    { label: "Fecha", value: dateLabel },
    { label: "Total", value: totalLabel },
  ]
    .map((r) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #E3E6EC;font-size:14px;color:#15223B99;">${escapeHtml(r.label)}</td>
        <td style="padding:8px 0 8px 12px;border-bottom:1px solid #E3E6EC;font-size:14px;font-weight:600;color:#15223B;text-align:right;">${escapeHtml(r.value)}</td>
      </tr>`)
    .join("");
  const body = `
    <p style="margin:0 0 16px;">Hola <strong>${escapeHtml(customerName)}</strong>,</p>
    <p style="margin:0 0 20px;">Gracias por tu compra en <strong>${escapeHtml(businessName)}</strong>. Te adjuntamos el comprobante en PDF.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows}</table>
    ${businessContact
      ? `<p style="margin:24px 0 0;font-size:13px;color:#15223B99;">¿Alguna duda? Respondé este correo o escribí a ${escapeHtml(businessName)}: ${escapeHtml(businessContact)}.</p>`
      : `<p style="margin:24px 0 0;font-size:13px;color:#15223B99;">¿Alguna duda? Respondé este correo.</p>`}
    <p style="margin:16px 0 0;font-size:12px;color:#15223B80;">Este documento no es un comprobante electrónico de Hacienda.</p>`;
  return layout(`Tu comprobante de ${escapeHtml(businessName)}`, body);
}

/** Correo con el reporte de ventas (o la liquidación de un proveedor) adjunto en PDF. */
export function productReportEmailHtml({
  businessName,
  title,
  message,
  rows,
  businessContact,
}: {
  businessName: string;
  /** "Liquidación de consignación" o "Reporte de ventas". */
  title: string;
  /** Lo que escribió el negocio; los saltos de línea se respetan. */
  message: string;
  /** Resumen en renglones: fechas, vendido, total a pagar. */
  rows: { label: string; value: string }[];
  businessContact: string;
}): string {
  const table = rows
    .map((r) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #E3E6EC;font-size:14px;color:#15223B99;">${escapeHtml(r.label)}</td>
        <td style="padding:8px 0 8px 12px;border-bottom:1px solid #E3E6EC;font-size:14px;font-weight:600;color:#15223B;text-align:right;">${escapeHtml(r.value)}</td>
      </tr>`)
    .join("");
  const paragraphs = message
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `<p style="margin:0 0 12px;">${escapeHtml(l)}</p>`)
    .join("");
  const body = `
    ${paragraphs}
    <p style="margin:0 0 20px;">Va adjunto el detalle en PDF, de parte de <strong>${escapeHtml(businessName)}</strong>.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${table}</table>
    ${businessContact
      ? `<p style="margin:24px 0 0;font-size:13px;color:#15223B99;">¿Alguna duda? Respondé este correo o escribí a ${escapeHtml(businessName)}: ${escapeHtml(businessContact)}.</p>`
      : `<p style="margin:24px 0 0;font-size:13px;color:#15223B99;">¿Alguna duda? Respondé este correo.</p>`}`;
  return layout(`${escapeHtml(title)} de ${escapeHtml(businessName)}`, body);
}
