// React Natives SafeAreaView gjør ingenting på Android, så menyen havnet bak systemknappene (Samsung).
// Den innebygde visningen finnes likevel i appen og legger inn riktig luft øverst og nederst. Virker med OTA.
export { default } from 'react-native/Libraries/Components/SafeAreaView/RCTSafeAreaViewNativeComponent';
