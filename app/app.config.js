// WEB_BASE settes bare når nettsiden bygges for GitHub Pages under en undermappe.
module.exports = ({ config }) => {
  // Oppdateringer over nett (OTA) slås på når prosjektet er koblet til Expo.
  const id = config.extra?.eas?.projectId;
  return { ...config, ...(id && { updates: { url: 'https://u.expo.dev/' + id } }), experiments: { baseUrl: process.env.WEB_BASE || '' } };
};
