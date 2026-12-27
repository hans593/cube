// WEB_BASE settes bare når nettsiden bygges for GitHub Pages under en undermappe.
module.exports = ({ config }) => ({ ...config, experiments: { baseUrl: process.env.WEB_BASE || '' } });
