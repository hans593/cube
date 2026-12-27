// Foreslår tegning ut fra hvor boligen ligger. Kartverket sier hva slags terreng det er i og rundt punktet.
export function pickScene(points) {
  const [centre, ...around] = points.map(p => p?.terreng || '');
  const city = t => /bebygg|industri/i.test(t), water = t => /hav|sjø|vann|elv/i.test(t);
  if (city(centre) && around.filter(city).length >= 5) return 'by'; // midt i byen, selv med vann i nærheten
  if (around.some(water) || water(centre)) return 'vann';
  return city(centre) ? 'by' : 'fjell';
}

export async function sceneFor(lat, lon) {
  // Punktet selv og åtte punkter rundt, omtrent 200 meter unna.
  const points = [[lon, lat]];
  for (let i = 0; i < 8; i++) points.push([lon + 0.0036 * Math.cos(i * Math.PI / 4), lat + 0.0018 * Math.sin(i * Math.PI / 4)]);
  try {
    const r = await fetch('https://ws.geonorge.no/hoydedata/v1/punkt?koordsys=4258&geojson=false&punkter=' + encodeURIComponent(JSON.stringify(points.map(p => p.map(x => Math.round(x * 1e6) / 1e6)))));
    if (!r.ok) return undefined;
    return pickScene((await r.json()).punkter || []);
  } catch { return undefined; } // uten svar beholdes tegningen som den er
}
