/* Shared, explicit vehicle identity -> thumbnail mapping. No display-name guessing.
 * Vanilla thumbnails are existing SCUM assets. Verified mod crops reuse the
 * author's in-game MIDWAY shop screenshot. Unknowns stay explicitly schematic.
 */
(() => {
  'use strict';
  const models = new Map();
  // Logs use entity-system names (Kinglet_Mariner_ES); DB/API rows may use
  // class paths or display aliases. Canonicalize those exact forms together.
  // Keep all other words: Rager_Door and custom models must not match Rager.
  const normalize = value => String(value || '').trim().replace(/^Vehicle:/i, '')
    .replace(/^.*[/.]/, '').replace(/['"]$/g, '')
    .replace(/^\uFFFD+/, '') // Corrupt padding has variable length; the remaining class must still match exactly.
    .replace(/(?:_(?:C|ES))+$/i, '').replace(/[\s_-]+/g, '').toLowerCase();
  function add(aliases, name, image, shape, illustrated = false) {
    for (const alias of aliases.split('|')) models.set(normalize(alias), {name, image, shape, illustrated});
  }
  add('BPC_Rager|Rager', 'Rager', 'ico_rager.png', 'pickup');
  add('BPC_Laika|Laika', 'Laika', 'ico_laika.png', 'car');
  add('BPC_WolfsWagen|WolfsWagen|Wolfswaggen', 'WolfsWagen', 'ico_wolfswagen.png', 'car');
  add('BPC_RIS|RIS|RIS Quad', 'RIS', 'ico_ris.png', 'quad');
  add('BPC_Dirtbike|Dirtbike|Dirt Bike', 'Dirtbike', 'ico_motorcycle_01_a.png', 'motorcycle');
  add('BPC_Cruiser|Cruiser', 'Cruiser', 'ico_cruiser.png', 'motorcycle');
  add('BPC_Sportbike|Sportbike', 'Sportbike', 'rc97_16d51a8bc961_ico_motorcycle_03.png', 'motorcycle');
  add('BPC_SidecarBike|SidecarBike|Sidecar Bike', 'Sidecar', 'ico_sidecarbike.png', 'motorcycle');
  add('BPC_CityBike|CityBike|City Bike|BP_Bicycle_01_A', 'City Bike', 'ico_bicycle_01_a.png', 'bicycle');
  add('BPC_MountainBike|MountainBike|Mountain Bike|BP_Bicycle_02_A', 'Mountain Bike', 'ico_bicycle_02_a.png', 'bicycle');
  add('BPC_Barba|Barba|Wooden Motorboat', 'Barba', 'motoredboat_a.png', 'boat');
  add('BP_Motorboat_02|BPC_Motorboat|Motorboat|Rubber Motorboat|BPC_Dinghy|Dinghy', 'Motorboat', 'ico_motorboat_02.png', 'boat');
  add('BPC_SUP|SUP', 'SUP', 'ico_sup_vicinity.png', 'boat');
  add('BPC_SmallRaft|BP_Improvised_Raft_Small|SmallRaft|Small Improvised Raft', 'Small Raft', 'ico_improsmallraft.png', 'boat');
  add('BPC_BigRaft|BigRaft|Big Improvised Raft', 'Big Raft', 'ico_improraftbig.png', 'boat');
  add('BPC_Kinglet_Duster|KingletDuster|Kinglet Duster', 'Kinglet Duster', 'ico_kinglet_duster_a.png', 'plane');
  add('BPC_Kinglet_Scout|KingletScout|Kinglet Scout', 'Kinglet Scout', '', 'plane');
  add('BPC_Kinglet_Mariner|KingletMariner|Kinglet Mariner', 'Kinglet Mariner', 'ico_kinglet_mariner.png', 'plane');
  add('BP_WheelBarrow_Improvised|BP_WheelBarrow_02|WheelBarrow_Improvised|WheelBarrow|Improvised Wheelbarrow', 'Wheelbarrow', 'ico_improwheelbarrow.png', 'wheelbarrow');
  add('BP_WheelBarrow_Metal|BP_WheelBarrow_01|MetalWheelBarrow|Metal Wheelbarrow', 'Metal Wheelbarrow', 'ico_wheelbarrow.png', 'wheelbarrow');
  add('BPC_Tractor|Tractor|BP_Tractor_01_A', 'Tractor', 'ico_tractor_01_a.png', 'truck');
  add('zzMIDWAY_BPC_MIDWAY_Kamaz|BPC_MIDWAY_Kamaz|КамАЗ|Kamaz', 'КамАЗ', '', 'truck');
  add('zzzzzMIDWAY_BPC_SpyHypersport|zzzzzMIDWAY_SpyHypersport|BPC_SpyHypersport|SpyHypersport|Спортбайк', 'Spy Hypersport', 'spy-hypersport-20261104.webp', 'motorcycle', true);
  add('zzMIDWAY_BP_MH6_LittleBird|BP_MH6_LittleBird|MH6_LittleBird|zzMIDWAY_BP_MH6_Vehicle|Вертолёт', 'MH-6 Little Bird', 'mh6-20261104.webp', 'helicopter', true);
  add('zzMIDWAY_BPC_Yacht|BPC_Yacht|zzMIDWAY_Yacht|Yacht|Яхта', 'Яхта', '', 'yacht');
  add('zzMIDWAY_BPC_V22_Osprey|BPC_V22_Osprey|zzMIDWAY_V22_Osprey|Конвертоплан', 'V-22 Osprey', 'osprey-20261104.webp', 'osprey', true);
  add('zzzzzzMIDWAY_BPC_Mig29|BPC_Mig29|zzzzzzMIDWAY_Mig29|Истребитель', 'МиГ-29', 'mig29-20261104.webp', 'jet', true);
  add('Скайлайн|Skyline|BPC_Skyline', 'Skyline', 'skyline-20261104.webp', 'sportscar', true);
  add('ZZ_HeliNK|HeliNK|Вертолет2', 'ZZ HeliNK', 'helank-20261104.webp', 'helicopter', true);
  add('ZZ_Truck|ЗИЛ', 'ZZ Truck', 'zz-truck-20261104.webp', 'truck', true);
  add('zzMIDWAY_MWTruck|MWTruck', 'MWTruck', 'mw-truck-20261104.webp', 'truck', true);
  // Exact saved/log aliases verified against the server's vehicle catalog
  // and retained journal evidence (2026-11-27); unrelated classes stay unknown.
  add('BPC_MIDWAY_Tank|MIDWAY_Tank|Танк|'+'z'.repeat(161)+'Tank', 'Танк', '', 'tank');
  add('ZZ_ZZHorse|Лошадь', 'Лошадь', '', 'horse');
  add('ZZ_ZZZCart|Лошадь_с_телегой', 'Лошадь с телегой', '', 'horse-cart');
  add('ZZ_ZZZZCart|Телега', 'Телега', '', 'cart');
  add('V6_Preta', 'Raptor 6×6', '', 'pickup');
  // Exact shipped V6 classname also occurs with 166 U+FFFD prefix characters.
  // Keep the alias scoped to this model to preserve other class identities.
  add('\uFFFD'.repeat(166)+'V6_Preta', 'Raptor 6×6', '', 'pickup');
  add('MWRaptor_BPC_MWRaptor|MWRaptor_MWRaptor|'+'\uFFFD'.repeat(37)+'MWRaptor_BPC_MWRaptor|'+'\uFFFD'.repeat(37)+'MWRaptor_MWRaptor', 'MIDWAY Raptor', '', 'pickup');
  add('MW_CamperTransport02|'+'\uFFFD'.repeat(29)+'MW_CamperTransport02', 'MIDWAY Camper', '', 'truck');
  // Exact in-game labels in mw-shop-transport.webp identify these eight crops.
  // The original image bytes are retained; SVG viewBox selects the corresponding
  // thumbnail without synthesizing a replacement vehicle or guessing by name.
  for(const [key,crop] of Object.entries({
    'BPC_V22_Osprey':[4320,175,170,100], 'BPC_Yacht':[4600,175,170,100],
    'BP_MH6_LittleBird':[4890,175,170,100], 'BPC_MIDWAY_Kamaz':[4320,490,170,100],
    'BPC_SpyHypersport':[4600,490,170,100], 'BPC_Mig29':[4890,490,170,100],
    'BPC_MIDWAY_Tank':[4320,800,170,100], 'BPC_Skyline':[4600,800,170,100]
  }))for(const model of models.values())if(model.name===models.get(normalize(key))?.name){model.gameCrop=crop;model.illustrated=false;model.image='';}
  for(const model of models.values())if(model.illustrated){model.image='';model.illustrated=false;}
  const gameIcons={
    'MIDWAY Camper':'ICO_MWCamper.png','MWTruck':'ICO_MWTruck.png',
    'Лошадь':'ICO_ZZ_Horse.png','Лошадь с телегой':'ICO_ZZ_HorseCart.png','Телега':'ICO_ZZ_Cart.png',
    'ZZ Truck':'ICO_ZZ_Truck.png','MIDWAY Raptor':'ICO_MWRaptor.png',
    'Raptor 6×6':'ICO_NexoBR_Velociraptor_Preta44.png','ZZ HeliNK':'ICO_HeliHuey.png'
  };
  for(const model of models.values())if(gameIcons[model.name]){model.image=gameIcons[model.name];model.gameAsset=true;delete model.gameCrop;}
  const wheels = '<g fill="#18212b" stroke="#b9c4cd" stroke-width="2"><circle cx="16" cy="34" r="5"/><circle cx="48" cy="34" r="5"/></g>';
  const drawings = {
    horse:'<path fill="#b69268" d="M13 19h24l5-9 8-5 7 4-2 9-8 1-4 10-5 2-2 13h-5V30H21l-4 14h-5l2-17-4-4-5 10-4-2 6-15z"/><path fill="#594735" d="m42 10 3-8 3 5 6-5-1 7-7 7-3 10-5-3zM12 18l-6 5-3 10 5-2 4-9z"/><circle fill="#1b2630" cx="52" cy="11" r="1.3"/>',
    cart:'<path fill="#b18d5d" d="M11 16h47l-4 16H16z"/><path stroke="#dbc397" stroke-width="2" d="M12 21h45M14 27h42M21 16v16m12-16v16m12-16v16M1 30h16"/><g fill="#24313b" stroke="#c6b89a" stroke-width="3"><circle cx="23" cy="36" r="7"/><circle cx="49" cy="36" r="7"/></g>',
    truck:'<path fill="#acb47b" d="M4 13h20l7 12v9H4zM32 12h28v21H32z"/><path fill="#324b60" d="M8 17h12l5 9H8z"/><path fill="#d7d8b7" d="M4 28h7v4H4zM32 14h28v3H32z"/><path stroke="#777e54" d="M39 18v11m7-11v11m7-11v11"/><g fill="#18212b" stroke="#b9c4cd" stroke-width="2"><circle cx="15" cy="35" r="5"/><circle cx="40" cy="35" r="5"/><circle cx="54" cy="35" r="5"/></g>',
    tank:'<path fill="#789066" d="m6 25 8-6h32l10 6 5 8H4zM25 19l3-9h15l6 9z"/><path stroke="#a9ba8a" stroke-width="4" d="M39 12h24"/><rect x="5" y="29" width="53" height="11" rx="5" fill="#27332c" stroke="#a1ad92" stroke-width="2"/><path stroke="#b0b8a7" stroke-width="5" stroke-dasharray="1 7" d="M12 35h41"/>',
    helicopter:'<path fill="#93a7b7" d="M23 19c5-9 22-8 25 4v8H22L7 19H2v-4h9z"/><path fill="#304f64" d="M35 16c5 0 10 4 10 9H34z"/><path stroke="#c1cbd2" stroke-width="2.5" d="M33 8v7M12 8h48M25 32v5m19-5v5M18 38h35M6 12v14"/>',
    yacht:'<path fill="#e1e7e9" d="M3 28h57L49 39H14zM19 26l8-12h17l9 12z"/><path fill="#6795af" d="m28 17-5 7h24l-6-7z"/><path stroke="#d1dce1" stroke-width="2" d="M35 14V5m0 0h12"/><path stroke="#7aa4b7" stroke-width="2" d="M14 34h36"/>',
    boat:'<path fill="#b4986d" d="M5 25h54L47 38H18z"/><path stroke="#e5c496" stroke-width="4" d="M14 24h38"/><path stroke="#3c5a66" stroke-width="3" d="M8 38h45"/>',
    sportscar:'<path fill="#adc4db" d="m4 25 14-3 9-10h18l10 13 6 3v7H4z"/><path fill="#254359" d="m28 16-6 7h28l-8-7z"/><path stroke="#d1e4f2" stroke-width="2" d="M4 20h16M5 28h8m40 0h7"/>'+wheels,
    motorcycle:'<path stroke="#cbd7df" stroke-width="3" fill="none" d="m16 34 13-17 15 3 4 14-19-4-13 4m28-14 3-8h-7"/><path fill="#de684b" d="m20 19 5-7 13 3 6 8-16 5z"/><path stroke="#283341" stroke-width="4" d="M14 17h13"/>'+wheels,
    bicycle:'<path stroke="#75bacd" stroke-width="2.5" fill="none" d="m16 34 9-17 10 17H16l24-17 8 17M21 15h8m7-2h6v4"/>'+wheels,
    plane:'<path fill="#d5c58b" d="M29 4h6l3 17 23 9v5l-24-4-1 10 9 4H20l9-4-1-10-25 4v-5l23-9z"/><path fill="#4c6f83" d="M29 15h6v12h-6z"/>',
    jet:'<path fill="#a4b7c4" d="m32 2 5 16 24 17-1 3-23-7 1 7 10 7H16l10-7 1-7-23 7-1-3 24-17z"/><path fill="#315166" d="M30 16h4v10h-4z"/>',
    osprey:'<path fill="#98aa9c" d="M29 4h6l4 24h18v6H37l2 9H25l2-9H7v-6h18z"/><path stroke="#ccd5cf" stroke-width="3" d="M10 17v20M54 17v20M1 18h19m24 0h19"/>',
    wheelbarrow:'<path fill="#8ea48a" d="m9 13 36 3-8 15H18z"/><path stroke="#b9c9b4" stroke-width="3" fill="none" d="m35 31 11-21h14M22 30l-3 8"/><circle fill="#26323a" stroke="#b9c4cd" stroke-width="2" cx="37" cy="35" r="6"/>',
    quad:'<path fill="#c38b53" d="m10 20 11-7h23l10 8v12H10z"/><path fill="#405c6b" d="M24 16h17v10H24z"/>'+wheels,
    pickup:'<path fill="#cea95c" d="M4 25h21V13h20l10 12h5v10H4z"/><path fill="#3a5e73" d="M30 17h12l7 8H30z"/>'+wheels,
    car:'<path fill="#a4b9c9" d="m4 26 12-4 8-10h23l9 14h4v9H4z"/><path fill="#3b596f" d="m27 16-6 8h29l-6-8z"/>'+wheels
  };
  function identity(row) {
    if(typeof row==='string')return row;
    // A player's chosen vehicle name is not model identity.
    return row?.assetId || row?.assetName || row?.asset || row?.class || row?.type || '';
  }
  function resolve(row) {
    const key=normalize(identity(row));
    return models.get(key) || (/^z*bpcmidwaytank$/.test(key) ? models.get('bpcmidwaytank') : null);
  }
  drawings['horse-cart']=`<g transform="translate(-1 2) scale(.65 .85)">${drawings.horse}</g><path stroke="#b8a183" stroke-width="2" d="M23 27h17"/><g transform="translate(30 8) scale(.55 .8)">${drawings.cart}</g>`;
  const svg = shape => `<svg class="vehicle-illustration" viewBox="0 0 64 48" aria-hidden="true">${drawings[shape] || drawings.car}</svg>`;
  function label(row) {
    return resolve(row)?.name || String(identity(row) || '').replace(/^\uFFFD+/, '').replace(/(?:_(?:C|ES))+$/i, '');
  }
  function displayName(row) {
    const name=typeof row==='object'?String(row?.name||'').trim():'';
    return name&&!/[\uFFFD\x00-\x1f]/.test(name)?name:(label(row)||'Транспорт');
  }
  function html(row) {
    const model=resolve(row), shape=model?.shape || 'car';
    const base=window.SCUMNED_PORTAL?'/panel-assets':'';
    if(model?.gameCrop)return `<span class="vehicle-art" data-vehicle-shape="${shape}"><svg class="vehicle-thumbnail" viewBox="${model.gameCrop.join(' ')}" aria-label="Игровое изображение"><image href="${base}/assets/vehicle-game/midway-shop-transport.webp" width="5120" height="1440"/></svg></span>`;
    // Constant filenames only; no server strings are interpolated as markup/URLs.
    const folder=model?.gameAsset ? 'vehicle-game' : model?.illustrated ? 'vehicle-illustrations' : 'scum-items/adminhelper';
    const image=model?.image ? `<img class="vehicle-thumbnail" src="${base}/assets/${folder}/${model.image}" alt="" decoding="async">` : '';
    return `<span class="vehicle-art" data-vehicle-shape="${shape}"${image?'':' title="Схема типа транспорта; игровой снимок пока отсутствует"'}>${svg(shape)}${image}</span>`;
  }
  // Transparent thumbnails must not be layered over the fallback drawing.
  // SVG visibility attributes avoid inline styles/handlers under strict CSP.
  document.addEventListener('load', event => {
    if(event.target instanceof HTMLImageElement && event.target.classList.contains('vehicle-thumbnail'))
      event.target.parentElement?.querySelector('.vehicle-illustration')?.setAttribute('visibility','hidden');
  },true);
  // Restore the fallback if an image fails, including after changing its src.
  document.addEventListener('error', event => {
    if(event.target instanceof HTMLImageElement && event.target.classList.contains('vehicle-thumbnail')) {
      event.target.parentElement?.querySelector('.vehicle-illustration')?.removeAttribute('visibility');
      event.target.remove();
    }
  },true);
  window.ScumVehicleIcons={resolve,identity,label,displayName,html,version:'20261130-model-labels-r1'};
})();
