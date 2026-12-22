(()=>{
 'use strict';
 const V=globalThis.VW;
 // 234 × 228 mark. Desktop/Icon.ps1 reads these same four absolute paths
 // for the Windows icon, including at small taskbar sizes.
 const petals=[
   'M0 161 L0 85 C0 45 27 17 63 17 C84 17 102 27 110 41 C116 62 104 94 76 104 C66 108 58 109 47 114 C25 122 10 144 0 161 Z',
   'M73 0 L151 0 C185 0 213 25 213 58 C213 78 205 99 190 104 C166 112 136 102 125 75 C121 65 119 54 114 44 C105 25 89 11 73 0 Z',
   'M234 65 L234 142 C234 181 207 209 172 209 C150 209 132 199 123 184 C117 161 128 131 155 121 C165 117 177 115 188 110 C208 101 223 82 234 65 Z',
   'M163 228 L81 228 C46 228 18 203 18 169 C18 148 27 129 42 121 C65 114 96 125 107 153 C111 164 114 174 119 185 C128 203 145 217 163 228 Z'
 ];
 const motif=petals.map(d=>`<path d="${d}"/>`).join('');
 const s='M585 192 L601 158 C616 162 634 165 651 165 C662 165 667 163 667 157 C667 151 662 149 650 148 L629 145 C600 141 587 130 587 110 C587 90 603 78 630 78 L699 78 L684 108 C669 105 655 104 638 104 C627 104 622 105 622 111 C622 115 626 116 638 118 L661 121 C689 125 702 136 702 155 C702 179 684 192 656 192 Z';
 // Outline both lines of the wordmark so it never depends on installed fonts.
 const project=`
   <path d="M300 12H315C332 12 332 35 315 35H308V47H300ZM308 19V29H314C321 29 321 19 314 19Z
     M362 12H377C392 12 394 29 384 34L391 47H382L376 35H370V47H362ZM370 19V29H376C383 29 383 19 376 19Z
     M442 12C465 12 465 47 442 47C418 47 418 12 442 12ZM442 18C429 18 429 41 442 41C455 41 455 18 442 18Z
     M508 12H516V35C516 49 497 52 491 39L498 37C501 43 508 41 508 35Z
     M553 12H577V19H561V26H575V32H561V40H577V47H553Z
     M643 21L637 24C633 15 618 17 618 29C618 41 632 44 637 35L643 38C635 54 610 49 610 29C610 10 635 5 643 21Z
     M675 12H702V19H692V47H684V19H675Z"/>`;
 const oasis=`
   <path d="M354 77C396 77 425 101 425 135C425 169 396 193 354 193C313 193 285 169 285 135C285 101 313 77 354 77Z
     M354 105C335 105 321 117 321 135C321 153 335 165 354 165C373 165 387 153 387 135C387 117 373 105 354 105Z
     M427 192L485 78H523L580 192H543L532 169H473L462 192ZM485 143H521L503 105Z
     M719 78H753V192H719Z"/>
   <path d="${s}"/><path transform="translate(188)" d="${s}"/>`;
 const wordmark=`<g fill="#fff0d9" fill-rule="evenodd">${project}${oasis}</g>`;
 const svg=(cls,width,height,body)=>`<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${width} ${height}" role="img" aria-label="PROJECT OASIS" translate="no" fill="#ff5809"><title class="brand-name">PROJECT OASIS</title>${body}</svg>`;
 V.ui.oasisBrand=()=>svg('os-brand',891,228,motif+wordmark);
 // The vehicle engine keeps the product's petals and OASIS lettering.
 V.ui.oasisEngineBrand=()=>`<svg xmlns="http://www.w3.org/2000/svg" class="os-engine-brand" viewBox="0 0 274 46"
   role="img" lang="en" translate="no" font-family="Segoe UI, Arial, sans-serif" fill="#fff0d9">
   <title>OASIS Native Engine</title>
   <g fill="#ff5809" transform="translate(0 1) scale(.19)">${motif}</g>
   <g fill-rule="evenodd" transform="translate(55 3) scale(.14) translate(-285 -77)">${oasis}</g>
   <text x="147" y="19" font-size="21.5" font-weight="600" textLength="124" lengthAdjust="spacingAndGlyphs">Native Engine</text>
   <text x="55" y="40" font-size="12" font-style="italic" fill="#d5c4b4" textLength="216" lengthAdjust="spacingAndGlyphs">Independent Vehicle Generation Engine</text>
 </svg>`;
 V.ui.oasisMark=()=>svg('os-mark',200,200,`<rect x="2" y="2" width="196" height="196" rx="42" fill="#0c0b0b" stroke="#a29f9d" stroke-width="2"/><g transform="translate(38 38) scale(.53 .544)">${motif}</g>`);
})();
