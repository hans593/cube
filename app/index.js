import { registerRootComponent } from 'expo';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);

// Nettsiden kan legges på startskjermen og åpnes da som en app, med eget ikon og uten adressefelt.
if (typeof document !== 'undefined') {
  for (const [rel, href] of [['manifest', '/manifest.webmanifest'], ['apple-touch-icon', '/icon-192.png']]) document.head.appendChild(Object.assign(document.createElement('link'), { rel, href }));
  document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color', content: '#143F32' }));
  document.title = 'SmartHeat';
}
