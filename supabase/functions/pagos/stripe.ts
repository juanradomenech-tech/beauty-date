// Ayudas de Stripe sin dependencias (las prueba src/lib/__tests__/pagos.test.ts)

// Formulario de la API de Stripe: objetos y listas con corchetes (line_items[0][price_data][currency]=eur)
export function form(obj: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => typeof x === 'object' ? form(x as Record<string, unknown>, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x)));
    else if (typeof v === 'object') form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

// Firma del aviso de Stripe: t=…,v1=… con HMAC-SHA256 de «t.cuerpo»; como mucho 5 minutos de diferencia
export async function firmaValida(body: string, header: string, secreto: string, ahoraMs: number) {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]).filter((p) => p.length === 2));
  const t = parts.t; const firmas = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !firmas.length || !secreto) return false;
  if (Math.abs(ahoraMs / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  return firmas.some((f) => f.length === hex.length && [...f].every((c, i) => c === hex[i]));
}
