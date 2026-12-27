// Ikoner og fjellmotiv fra designforslaget. Lisensen for ikonene (Lucide) står nederst og skal følge med.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Circle, Rect, G } from 'react-native-svg';
import { C } from './theme';

const types = { path: Path, circle: Circle, rect: Rect };
export function Icon({ name, size=22, color=C.fg }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} strokeWidth={1.85}
    strokeLinecap="round" strokeLinejoin="round" fill="none" accessible={false}>
    {art[name].map(([type, props],i) => React.createElement(types[type],{...props,key:i}))}
  </Svg>;
}

// Velger tegning for boligen. Uten valg vises fjellet.
export function Scene({ name }) {
  return name === 'by' ? <City /> : name === 'vann' ? <Water /> : <Mountains />;
}

const Frame = ({ children }) => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Svg width="100%" height="100%" viewBox="0 0 390 228" preserveAspectRatio="none" accessible={false}>
      <Rect width="390" height="228" fill="#143F32"/>
      {children}
    </Svg>
  </View>
);
const windows = (x, y, cols, rows, lit) => Array.from({ length: cols * rows }, (_, i) =>
  <Rect key={x + '-' + i} x={x + (i % cols) * 9} y={y + Math.floor(i / cols) * 11} width="4" height="6" fill={lit.includes(i) ? '#FFD991' : '#2E5A47'}/>);

function City() {
  return (
    <Frame>
      <Circle cx="293" cy="62" r="15" fill="#FFF3CB"/>
      <G fill="#41745E"><Rect x="150" y="128" width="34" height="80"/><Rect x="226" y="108" width="28" height="100"/><Rect x="300" y="120" width="40" height="90"/><Rect x="96" y="146" width="30" height="60"/></G>
      <G fill="#68917A"><Rect x="0" y="152" width="44" height="60"/><Rect x="178" y="142" width="52" height="66"/><Rect x="350" y="138" width="40" height="70"/></G>
      <G fill="#223D33">
        <Path d="M40 140L62 122 84 140V200H40Z"/><Rect x="116" y="158" width="46" height="45"/><Path d="M205 160L229 141 253 160V200H205Z"/>
        <Rect x="262" y="132" width="38" height="70"/><Rect x="312" y="164" width="52" height="40"/></G>
      <Path d="M40 140L62 122 84 140 79 141 62 128 45 141ZM205 160L229 141 253 160 247 161 229 147 211 161Z" fill="#F4F4E3"/>
      {windows(48, 150, 4, 4, [1, 6, 8, 15])}{windows(122, 165, 4, 3, [2, 5, 9])}{windows(214, 168, 4, 2, [0, 6])}{windows(268, 140, 3, 5, [1, 5, 9, 13])}{windows(320, 172, 5, 2, [2, 7, 8])}
      <Path d="M0 196Q110 186 200 199T390 190V228H0Z" fill="#ABC8B4"/>
      <Path d="M0 205Q130 222 240 208T390 204V228H0Z" fill="#E0ECDA"/>
      {[[24,196,.55],[100,199,.45],[186,203,.6],[376,195,.7]].map(([x,y,k]) =>
        <Path key={x} transform={'translate('+x+' '+y+') scale('+k+')'} fill="#173E31" d="M0 -55L10 -31 6 -33 14 -17 8 -20 17 -4 2 -5 2 0H-2V-5L-17 -4 -8 -20 -14 -17 -6 -33 -10 -31Z"/>)}
    </Frame>
  );
}

function Water() {
  return (
    <Frame>
      <Circle cx="293" cy="82" r="15" fill="#FFF3CB"/>
      <Path d="M0 150L70 122 130 141 196 118 250 146 318 112 390 140V165H0Z" fill="#68917A"/>
      <Path d="M0 156Q80 138 160 154T320 146L390 150V165H0Z" fill="#41745E"/>
      <Rect y="160" width="390" height="68" fill="#9BBFB4"/>
      <G stroke="#FFF3CB" strokeWidth="3" strokeLinecap="round"><Path d="M279 168h28M285 176h18M275 186h16M296 186h14M287 198h12"/></G>
      <G stroke="#E0ECDA" strokeWidth="2" strokeLinecap="round"><Path d="M40 178h34M110 194h46M190 172h24M222 208h40M334 196h30M20 210h28"/></G>
      <Path d="M300 160Q340 148 390 152V181Q345 178 300 160Z" fill="#ABC8B4"/>
      <G fill="#223D33"><Rect x="322" y="143" width="42" height="18"/><Path d="M313 146L332 132H356L373 146Z"/></G>
      <Path d="M314 143L332 129H356L371 141 354 135H334L319 146Z" fill="#F4F4E3"/>
      <Rect x="330" y="148" width="7" height="8" fill="#FFD991"/><Rect x="347" y="148" width="10" height="8" fill="#FFD991"/>
      <Path d="M292 166H320V170H292Z" fill="#223D33"/>
      <Path d="M118 176H170L160 188H128Z" fill="#223D33"/><Path d="M142 130V173H116Z" fill="#F4F4E3"/><Path d="M146 138L167 173H146Z" fill="#E0ECDA"/>
      {[[18,162,.8],[34,160,.55],[376,158,.9]].map(([x,y,k]) =>
        <Path key={x} transform={'translate('+x+' '+y+') scale('+k+')'} fill="#173E31" d="M0 -55L10 -31 6 -33 14 -17 8 -20 17 -4 2 -5 2 0H-2V-5L-17 -4 -8 -20 -14 -17 -6 -33 -10 -31Z"/>)}
      <Path d="M0 160Q30 156 62 164Q28 172 0 172Z" fill="#ABC8B4"/>
      <Path d="M0 216Q120 204 220 220T390 214V228H0Z" fill="#E0ECDA"/>
    </Frame>
  );
}

export function Mountains() {
  return <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Svg width="100%" height="100%" viewBox="0 0 390 228" preserveAspectRatio="none" accessible={false}>
      <Rect width="390" height="228" fill="#143F32"/>
      <Circle cx="293" cy="86" r="15" fill="#FFF3CB"/>
      <Path d="M0 183L96 145 141 155 217 113 260 139 330 105 390 134V228H0Z" fill="#68917A"/>
      <Path d="M85 182L190 116 220 94 237 102 290 148 333 118 390 153V228H85Z" fill="#9BB9A1"/>
      <Path d="M139 151L220 94 237 102 278 139 235 112 222 117 213 109 194 129 193 122Z" fill="#F0F3DD"/>
      <Path d="M0 164L40 148 96 173 170 142 228 162 308 131 390 154V228H0Z" fill="#41745E"/>
      <Path d="M0 179Q64 152 175 188Q300 146 390 163V228H0Z" fill="#ABC8B4"/>
      <Path d="M0 172Q116 213 210 181T390 164V228H0Z" fill="#E0ECDA"/>
      <G fill="#223D33"><Rect x="282" y="151" width="49" height="20"/>
        <Path d="M271 154L291 139H320L339 154Z"/><Path d="M272 151L291 137H322L336 150 318 142H293L277 154Z" fill="#F4F4E3"/>
        <Rect x="291" y="156" width="7" height="9" fill="#FFD991"/><Rect x="310" y="156" width="10" height="9" fill="#FFD991"/></G>
      {[[8,186,1.15],[30,181,.76],[49,183,.48],[260,172,.64],[345,176,1],[369,178,1.72],[389,181,1.1]].map(([x,y,k])=>
        <Path key={x} transform={'translate('+x+' '+y+') scale('+k+')'} fill="#173E31" d="M0 -55L10 -31 6 -33 14 -17 8 -20 17 -4 2 -5 2 0H-2V-5L-17 -4 -8 -20 -14 -17 -6 -33 -10 -31Z"/>)}
    </Svg>
  </View>;
}

/* Lucide icon data.
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const art = {"Sofa":[["path",{"d":"M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"}],["path",{"d":"M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"}],["path",{"d":"M4 18v2"}],["path",{"d":"M20 18v2"}],["path",{"d":"M12 4v9"}]],"Bath":[["path",{"d":"M10 4 8 6"}],["path",{"d":"M17 19v2"}],["path",{"d":"M2 12h20"}],["path",{"d":"M7 19v2"}],["path",{"d":"M9 5 7.621 3.621A2.121 2.121 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"}]],"BedDouble":[["path",{"d":"M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"}],["path",{"d":"M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"}],["path",{"d":"M12 4v6"}],["path",{"d":"M2 18h20"}]],"CookingPot":[["path",{"d":"M2 12h20"}],["path",{"d":"M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"}],["path",{"d":"m4 8 16-4"}],["path",{"d":"m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8"}]],"Box":[["path",{"d":"M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"}],["path",{"d":"m3.3 7 8.7 5 8.7-5"}],["path",{"d":"M12 22V12"}]],"Snowflake":[["path",{"d":"m10 20-1.25-2.5L6 18"}],["path",{"d":"M10 4 8.75 6.5 6 6"}],["path",{"d":"m14 20 1.25-2.5L18 18"}],["path",{"d":"m14 4 1.25 2.5L18 6"}],["path",{"d":"m17 21-3-6h-4"}],["path",{"d":"m17 3-3 6 1.5 3"}],["path",{"d":"M2 12h6.5L10 9"}],["path",{"d":"m20 10-1.5 2 1.5 2"}],["path",{"d":"M22 12h-6.5L14 15"}],["path",{"d":"m4 10 1.5 2L4 14"}],["path",{"d":"m7 21 3-6-1.5-3"}],["path",{"d":"m7 3 3 6h4"}]],"House":[["path",{"d":"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"}],["path",{"d":"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"}]],"DoorOpen":[["path",{"d":"M11 20H2"}],["path",{"d":"M11 4.562v16.157a1 1 0 0 0 1.242.97L19 20V5.562a2 2 0 0 0-1.515-1.94l-4-1A2 2 0 0 0 11 4.561z"}],["path",{"d":"M11 4H8a2 2 0 0 0-2 2v14"}],["path",{"d":"M14 12h.01"}],["path",{"d":"M22 20h-3"}]],"Moon":[["path",{"d":"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"}]],"Flame":[["path",{"d":"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"}]],"ChevronRight":[["path",{"d":"m9 18 6-6-6-6"}]],"ChevronLeft":[["path",{"d":"m15 18-6-6 6-6"}]],"ChevronDown":[["path",{"d":"m6 9 6 6 6-6"}]],"Plus":[["path",{"d":"M5 12h14"}],["path",{"d":"M12 5v14"}]],"Minus":[["path",{"d":"M5 12h14"}]],"Check":[["path",{"d":"M20 6 9 17l-5-5"}]],"Sun":[["circle",{"cx":"12","cy":"12","r":"4"}],["path",{"d":"M12 2v2"}],["path",{"d":"M12 20v2"}],["path",{"d":"m4.93 4.93 1.41 1.41"}],["path",{"d":"m17.66 17.66 1.41 1.41"}],["path",{"d":"M2 12h2"}],["path",{"d":"M20 12h2"}],["path",{"d":"m6.34 17.66-1.41 1.41"}],["path",{"d":"m19.07 4.93-1.41 1.41"}]],"CalendarDays":[["path",{"d":"M8 2v4"}],["path",{"d":"M16 2v4"}],["rect",{"width":"18","height":"18","x":"3","y":"4","rx":"2"}],["path",{"d":"M3 10h18"}],["path",{"d":"M8 14h.01"}],["path",{"d":"M12 14h.01"}],["path",{"d":"M16 14h.01"}],["path",{"d":"M8 18h.01"}],["path",{"d":"M12 18h.01"}],["path",{"d":"M16 18h.01"}]],"Ellipsis":[["circle",{"cx":"12","cy":"12","r":"1"}],["circle",{"cx":"19","cy":"12","r":"1"}],["circle",{"cx":"5","cy":"12","r":"1"}]],"Wifi":[["path",{"d":"M12 20h.01"}],["path",{"d":"M2 8.82a15 15 0 0 1 20 0"}],["path",{"d":"M5 12.859a10 10 0 0 1 14 0"}],["path",{"d":"M8.5 16.429a5 5 0 0 1 7 0"}]],"Cloud":[["path",{"d":"M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"}]],"Clock":[["circle",{"cx":"12","cy":"12","r":"10"}],["path",{"d":"M12 6v6l4 2"}]]};

