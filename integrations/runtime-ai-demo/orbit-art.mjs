// Original, self-contained vector scenes. No external images or font files.
const svg = (w,h,body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
const rect = (x,y,w,h,r,fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const circle = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;

export function observatory(cover, story = false) {
  let seed = 3012;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const stars = repeat(320, () => {
    const x = Math.floor(random()*2560), y = Math.floor(random()*900);
    const point = circle(x, y, Math.floor(random()**4*4)+1, random()>.2?'#e0edff':'#eac4a2');
    return cover && x > 490 && x < 1520 && y > 140 && y < 465 ? '' : point;
  });
  const sunX = cover && story ? 1650 : 1910;
  const sunY = cover && story ? 534 : 564;
  const panel = repeat(4,i => `<g transform="translate(${i*180},0)">
    ${rect(0,0,166,188,5,'#142944')}${rect(9,9,146,168,4,'#254b6a')}
    ${repeat(7,k=>rect(10+k*21,12,3,164,0,'#648ea1'))}
    ${repeat(4,k=>rect(9,38+k*39,146,3,0,'#102e45'))}</g>`);
  const side = `<path fill="#0a162a" d="M0 0H435L230 184L135 791L364 1140H0Z"/>
    <path d="M400 0L195 163L93 804L329 1166" fill="none" stroke="#42546b" stroke-width="46"/>
    <path d="M443 0L242 180L145 792L372 1135" fill="none" stroke="#91a7ac" stroke-width="9"/>
    <path d="M50 201L94 165L0 744V525Z" fill="#546878"/>
    <path d="M193 254L123 683" fill="none" stroke="#d99559" stroke-width="8"/>`;
  return svg(2560,1440,`<defs>
    <linearGradient id="night" x2=".28" y2="1"><stop stop-color="#081226"/><stop offset=".55" stop-color="#244264"/><stop offset="1" stop-color="#865e67"/></linearGradient>
    <linearGradient id="ocean" x2=".18" y2=".96"><stop stop-color="#9cb8be"/><stop offset=".14" stop-color="#477392"/><stop offset=".56" stop-color="#194263"/><stop offset="1" stop-color="#081e36"/></linearGradient>
    <radialGradient id="sun"><stop stop-color="#fffce2"/><stop offset=".13" stop-color="#fff3b6"/><stop offset=".4" stop-color="#f0ad68" stop-opacity=".48"/><stop offset="1" stop-color="#cf654d" stop-opacity="0"/></radialGradient>
    <linearGradient id="rim"><stop stop-color="#c3e6f8"/><stop offset=".6" stop-color="#fde2aa"/><stop offset=".82" stop-color="#fff8e4"/><stop offset="1" stop-color="#e28e5d"/></linearGradient>
  </defs>
  ${rect(0,0,2560,1440,0,'url(#night)')}
  <g opacity=".9">${stars}</g>
  <g fill="none" stroke="#98c5d7" stroke-width="2" opacity="${cover ? '.13' : '.38'}">
    <path d="M0 882Q194 321 1711 0M160 1110Q987 0 2450 0" stroke-dasharray="14 22"/>
    <path d="M-34 905Q465 332 2408 65"/></g>
  ${cover ? '' : circle(854,355,9,'#b7e6e3') + circle(636,291,7,'#f4ce9e')}
  <path d="M0 1080 Q780 237 2560 694V1440H0Z" fill="url(#ocean)" stroke="#5699b0" stroke-width="51"/>
  <path d="M0 1080 Q780 237 2560 694" fill="none" stroke="url(#rim)" stroke-width="14"/>
  <g fill="#a5c2c5" opacity=".45">
    <path d="M166 1003Q670 607 1342 611L1203 633L1021 647L830 708L673 748L452 842Z"/>
    <path d="M739 824L1094 716L1213 698L1380 708L1522 696L1635 728L1375 730L1238 748L911 819Z"/>
    <path d="M1375 621Q1886 558 2454 780L1930 667L1802 668Z"/>
    <path d="M1644 786Q2011 678 2392 890L2066 806L1779 831Z"/>
    <path d="M217 1057L673 877L875 897L962 875L891 920L635 947Z"/>
  </g>
  ${circle(sunX,sunY,534,'url(#sun)')}${circle(sunX,sunY,71,'#ffefc0')}
  <g transform="${cover ? 'translate(-167 680) rotate(-15) scale(.76)' : 'translate(-114 638) rotate(-18) scale(.89)'}">
    ${rect(0,80,932,33,5,'#152035')}${panel}${rect(734,39,68,121,7,'#819298')}
    ${rect(752,43,12,112,5,'#e2ac6f')}${rect(902,40,26,129,12,'#b9c5c8')}</g>
  ${side}<g transform="translate(2560 0) scale(-1 1)">${side}</g>
  <path d="M0 0H2560L2136 108H424Z" fill="#0d1a2e"/>
  ${rect(716,57,1128,15,7,'#51687b')}${rect(932,57,696,15,7,'#d1e5e3')}
  <path d="M0 955L380 1054H2180L2560 955V1440H0Z" fill="#101f33" stroke="#577185" stroke-width="12"/>
  ${repeat(2,i=>`<g transform="translate(${i*2560} 0) scale(${i?-1:1} 1)">
    <path d="M0 944L684 877L946 1130L0 1292Z" fill="#354b60" stroke="#0c182b" stroke-width="23"/>
    <g transform="matrix(1 -.12 .5 .68 30 973)">
      ${rect(0,0,590,210,20,'#0c182b')}${rect(16,18,555,175,12,'#184354')}
      <path d="M40 120H114L166 56L220 146L259 88H376" fill="none" stroke="#72d9d2" stroke-width="10"/>
      ${repeat(7,k=>rect(416+k*18,66-k%4*9,9,99+k%4*9,1,'#eaaa65'))}</g>
  </g>`)}
  ${cover ? `<g transform="translate(${story ? 84 : 178} -86)" fill="#f5f5ef" font-family="Microsoft YaHei, sans-serif" font-weight="700">
    <text x="514" y="306" font-size="36" letter-spacing="12">${story ? 'THE EIGHTH SUNRISE' : 'ORBITAL OBSERVATORY'}</text>
    <text x="501" y="486" font-size="148" letter-spacing="13">${story ? '第八次日出' : '环轨观测站'}</text>
    ${rect(518,532,117,11,5,'#ffc27a')}</g>` : ''}`);
}

export function operator(pose) {
  const photos = pose === 'photos';
  const check = pose === 'check';
  const light = photos ? '#ffd487' : '#8aeee0';
  const screen = photos ? '<path d="M331 483Q374 409 418 483 M520 483Q564 409 607 483" fill="none" stroke="#ffd487" stroke-width="22" stroke-linecap="round"/>'
    : circle(373,461,31,light) + (check?rect(520,450,89,22,11,light):circle(560,461,31,light));
  return svg(1320,1440,`<defs>
    <linearGradient id="case" x1=".2" y1=".1" x2=".64" y2="1"><stop stop-color="#fff9e8"/><stop offset=".72" stop-color="#dfdfd5"/><stop offset="1" stop-color="#9aaeb6"/></linearGradient>
    <linearGradient id="glass" x2=".6" y2="1"><stop stop-color="#265469"/><stop offset="1" stop-color="#0a1729"/></linearGradient>
  </defs>
  <g transform="translate(190 0)" stroke="#112339" stroke-width="19" stroke-linejoin="round" stroke-linecap="round">
    <path d="M349 950L302 1287L409 1304L470 1017L530 1304L649 1287L582 950Z" fill="#263948"/>
    <path fill="#475b66" d="M291 1248H420V1341H225Q209 1261 291 1248ZM635 1248H507V1341H702Q718 1261 635 1248Z"/>
    ${rect(369,570,196,120,33,'#334a5c')}
    <path d="M312 647Q465 619 616 649L669 937Q641 1040 483 1045Q305 1042 261 937Z" fill="url(#case)"/>
    <path d="M278 857Q471 906 653 857L665 941Q592 995 456 991Q309 985 264 938Z" fill="#da7d40"/>
    ${rect(349,733,230,94,25,'#223d4b')}
    <g stroke="none">${repeat(4,k=>rect(373+k*28,760,18,40,6,k===3?'#51707a':light))}${circle(532,780,17,'#f7b161')}</g>
    <g transform="rotate(${photos ? 6 : check ? -7 : 0} 470 511)">
      <path d="M589 306L667 169" stroke-width="24"/>
      ${circle(675,153,39,'#ed954e')}
      ${rect(120,342,690,220,88,'#ee9449')}
      ${rect(176,228,584,416,151,'url(#case)')}
      ${rect(228,301,475,287,109,'url(#glass)')}
      <path d="M260 412Q272 341 354 340H520" fill="none" stroke="#527889" stroke-width="13"/>
      ${screen}
      <path d="M435 525Q465 ${photos ? 568 : 544} 495 525" fill="none" stroke="${light}" stroke-width="13"/>
      ${circle(293,511,12,'#ef9d5a')}${circle(633,511,12,'#ef9d5a')}
    </g>
    <g transform="rotate(${check?69:12} 246 739)">
      ${rect(164,665,153,303,72,'url(#case)')}${rect(171,887,139,47,17,'#e58645')}
      ${circle(244,994,56,'#526a78')}
      ${check ? '<path d="M206 990L189 1071L214 1100M273 999L264 1075" fill="none" stroke-width="34"/>' : ''}</g>
    <g transform="rotate(${photos?-63:-11} 681 736)">
      ${rect(613,668,153,303,72,'url(#case)')}${rect(620,887,139,47,17,'#e58645')}${circle(684,994,56,'#526a78')}</g>
    ${photos?`<g transform="translate(620 606) rotate(12)">
      ${rect(0,0,291,219,14,'#fffbeb')}${rect(25,24,242,143,7,'#224568')}
      <path d="M29 157Q137 32 259 116V162H29Z" fill="#719cab" stroke="none"/>
      ${circle(195,76,28,'#ffe2a0')}${rect(85,198,124,50,25,'#516a77')}</g>`:''}
  </g>`);
}
