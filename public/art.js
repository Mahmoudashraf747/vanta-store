/* Placeholder illustrations: used only when a product has no uploaded photo. */
(function () {
'use strict';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* ---------- Placeholder art (inline SVG, no photos) ---------- */
const GARMENT = {
  tee:    {d:'M140 96 L80 128 L46 232 L100 254 L112 196 L112 436 L288 436 L288 196 L300 254 L354 232 L320 128 L260 96 Q200 150 140 96 Z'},
  hoodie: {d:'M138 110 Q140 40 200 40 Q260 40 262 110 L318 128 L352 236 L298 258 L288 198 L288 440 L112 440 L112 198 L102 258 L48 236 L82 128 Z'},
  sweat:  {d:'M140 96 L80 128 L46 232 L100 254 L112 196 L112 436 L288 436 L288 196 L300 254 L354 232 L320 128 L260 96 Q200 150 140 96 Z'},
  cargo:  {d:'M112 60 L288 60 L300 300 L330 468 L226 468 L200 300 L174 468 L70 468 L100 300 Z'},
  jogger: {d:'M118 60 L282 60 L294 300 L304 468 L240 468 L200 340 L160 468 L96 468 L106 300 Z'},
  cap:    {d:'M104 262 Q104 124 200 124 Q296 124 296 262 Z'},
  tote:   {d:'M112 170 L288 170 L298 452 L102 452 Z'},
  beanie: {d:'M116 250 Q116 92 200 92 Q284 92 284 250 Z'}
};
function garmentSVG(type, color, view){
  const g = GARMENT[type] || GARMENT.tee;
  const ink = 'rgba(184,184,184,.32)';
  const vb = view === 'detail' ? '130 150 140 140' : '0 0 400 500';
  let extra = '';
  if (type === 'tee' || type === 'sweat') {
    extra = (view === 'back' ? '<path d="M150 98 Q200 122 250 98" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="5"/>' : '<path d="M140 96 Q200 150 260 96" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="5"/>')
      + '<rect x="176" y="206" width="48" height="10" fill="rgba(245,245,245,.16)"/>';
  } else if (type === 'hoodie') {
    extra = '<path d="M170 118 Q200 92 230 118 Q200 140 170 118Z" fill="rgba(0,0,0,.55)"/>'
      + '<path d="M150 360 L250 360 L256 404 L144 404 Z" fill="rgba(0,0,0,.22)" stroke="' + ink + '"/>';
  } else if (type === 'cargo') {
    extra = '<rect x="118" y="300" width="66" height="84" rx="3" fill="rgba(0,0,0,.28)" stroke="' + ink + '"/>'
      + '<rect x="216" y="300" width="66" height="84" rx="3" fill="rgba(0,0,0,.28)" stroke="' + ink + '"/>'
      + '<path d="M120 200 L280 200" stroke="' + ink + '" stroke-width="2"/>';
  } else if (type === 'jogger') {
    extra = '<rect x="96" y="440" width="76" height="28" fill="rgba(0,0,0,.3)"/><rect x="228" y="440" width="76" height="28" fill="rgba(0,0,0,.3)"/>';
  } else if (type === 'cap') {
    extra = '<path d="M84 262 L316 262 L290 292 L110 292 Z" fill="' + color + '" stroke="' + ink + '" stroke-width="2"/><circle cx="200" cy="124" r="8" fill="rgba(0,0,0,.4)"/>';
  } else if (type === 'tote') {
    extra = '<path d="M158 172 Q200 66 242 172" fill="none" stroke="' + color + '" stroke-width="12" stroke-linecap="round"/><rect x="176" y="300" width="48" height="10" fill="rgba(245,245,245,.16)"/>';
  } else if (type === 'beanie') {
    extra = '<rect x="108" y="226" width="184" height="46" rx="6" fill="rgba(0,0,0,.3)"/>';
  }
  const shadow = view === 'detail' ? '' : '<ellipse cx="200" cy="466" rx="150" ry="12" fill="#000" opacity=".5"/>';
  const tag = type === 'cap' ? '' : '';
  return '<svg viewBox="' + vb + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Placeholder illustration of a ' + esc(type) + ' in ' + esc(color) + '">'
    + shadow
    + '<path d="' + g.d + '" fill="' + color + '" stroke="' + ink + '" stroke-width="2" stroke-linejoin="round"/>'
    + extra + tag + '</svg>';
}
function heroSVG(){
  return '<svg viewBox="0 0 400 500" role="img" aria-label="Placeholder campaign visual: a model in an oversized black tee">'
    + '<defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2e2e2e"/><stop offset="1" stop-color="#0b0b0b"/></linearGradient>'
    + '<radialGradient id="hl" cx=".5" cy=".3" r=".6"><stop offset="0" stop-color="#B8B8B8" stop-opacity=".3"/><stop offset="1" stop-color="#090909" stop-opacity="0"/></radialGradient></defs>'
    + '<rect width="400" height="500" fill="url(#hl)"/>'
    + '<ellipse cx="200" cy="472" rx="170" ry="14" fill="#000" opacity=".7"/>'
    + '<g fill="url(#hg)" stroke="#B8B8B8" stroke-opacity=".4" stroke-width="1.5" stroke-linejoin="round">'
    + '<rect x="186" y="104" width="28" height="30"/>'
    + '<circle cx="200" cy="80" r="34"/>'
    + '<path d="M150 126 Q200 150 250 126 L300 150 L346 262 L296 284 L284 230 L284 340 L116 340 L116 230 L104 284 L54 262 L100 150 Z"/>'
    + '<path d="M118 330 L282 330 L300 470 L214 470 L200 380 L186 470 L100 470 Z"/>'
    + '</g>'
    + '<path d="M200 150 L200 330" stroke="#B8B8B8" stroke-opacity=".12"/>'
    + '</svg>';
}
window.VantaArt = { garmentSVG, heroSVG };
})();
