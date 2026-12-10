// Prueba sin dependencias: `node src/lib/reviewLink.test.ts` (Node 23.6+).
// El enlace firmado del correo para aprobar o rechazar un comprobante.
process.env.JWT_SECRET = 'secreto-de-prueba';
const { createReviewLinkToken, verifyReviewLinkToken, LINK_TTL_DAYS } = await import('./reviewLink.ts');

let failed = 0;
function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FALLA'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (esperado ${JSON.stringify(expected)})`}`);
}

const pay = '65a1b2c3d4e5f6a7b8c9d0e1';
const proof = '75a1b2c3d4e5f6a7b8c9d0e2';
const now = Date.UTC(2026, 11, 10);
const token = createReviewLinkToken(pay, proof, now);

eq('un enlace recién hecho vale', verifyReviewLinkToken(token, now), { paymentId: pay, proofId: proof });
eq('sigue valiendo el último día', verifyReviewLinkToken(token, now + (LINK_TTL_DAYS * 24 - 1) * 3600_000)?.paymentId, pay);
eq('vencido no vale', verifyReviewLinkToken(token, now + (LINK_TTL_DAYS * 24 + 1) * 3600_000), null);

const [p, pr, exp, sig] = token.split('.');
const other = '65a1b2c3d4e5f6a7b8c9d0ff';
eq('cambiarle la factura no vale', verifyReviewLinkToken(`${other}.${pr}.${exp}.${sig}`, now), null);
eq('alargarle la fecha no vale', verifyReviewLinkToken(`${p}.${pr}.${Number(exp) + 999999}.${sig}`, now), null);
eq('firma alterada no vale', verifyReviewLinkToken(`${p}.${pr}.${exp}.${sig.slice(0, -2)}xx`, now), null);
eq('basura no vale', verifyReviewLinkToken('hola', now), null);
eq('sin token no vale', verifyReviewLinkToken(undefined, now), null);

process.env.JWT_SECRET = 'otro-secreto';
eq('firmado con otro secreto no vale', verifyReviewLinkToken(token, now), null);

console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodo bien');
process.exit(failed ? 1 : 0);
