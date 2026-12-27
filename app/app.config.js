// WEB_BASE settes bare når nettsiden bygges for GitHub Pages (/cube).
module.exports = ({ config }) => ({ ...config, experiments: { baseUrl: process.env.WEB_BASE || '' } });
