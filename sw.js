// RED ZONE MOBILE — guarda o jogo no aparelho para abrir rápido e funcionar sem internet
const V='opx-v140';
const APP=['./', 'VoiceChatManager.js?v=138', 'KitArcanjo.js?v=139', 'kit_arcanjo_card.webp', 'BotConfig.js?v=138', 'BotPerception.js?v=138', 'BotNavigation.js?v=138', 'BotCombat.js?v=138', 'BotSquadCoordinator.js?v=138', 'BotUtilityAI.js?v=138', 'BotBrain.js?v=138', 'T_BrankElite_Armor_BaseColor.jpg', 'T_BrankElite_Armor_Normal.jpg', 'T_BrankElite_Armor_ORM.jpg', 'T_BrankElite_Cloth_BaseColor.jpg', 'T_BrankElite_Cloth_Normal.jpg', 'T_BrankElite_Cloth_ORM.jpg', 'T_Thaylla_Armor_BaseColor.jpg', 'T_Thaylla_Armor_Normal.jpg', 'T_Thaylla_Armor_ORM.jpg', 'T_Thaylla_Cloth_BaseColor.jpg', 'T_Thaylla_Cloth_Normal.jpg', 'T_Thaylla_Cloth_ORM.jpg', 'apple-touch-icon.png', 'brank_mesh.txt', 'capa.jpg', 'gx_nade.jpg', 'gx_wall.jpg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'index.html', 'inicio.jpg', 'mochila_thay.txt', 'T_Mochila_Tecido_BaseColor.jpg', 'T_Mochila_Tecido_Normal.jpg', 'T_Mochila_Tecido_ORM.jpg', 'T_Mochila_Detalhes_BaseColor.png', 'T_Mochila_Detalhes_Normal.jpg', 'T_Mochila_Detalhes_ORM.jpg', 'manifest.json', 'rajdhani-latin-500-normal.woff2', 'rajdhani-latin-600-normal.woff2', 'rajdhani-latin-700-normal.woff2', 'speed_mesh.txt', 'speed_skin.jpg', 'thaylla_eye.jpg', 'thaylla_hair.png', 'thaylla_hair.txt', 'thaylla_mesh.txt', 'thaylla_outfit.txt', 'thaylla_skin.jpg', 'T_Prisma_BaseColor.jpg', 'T_Prisma_Mask.jpg', 'mayk_mesh.txt', 'mayk2_outfit.txt', 'mayk2_skin.jpg', 'mayk_outfit.txt', 'mayk_skin.jpg', 'T_Mayk_Armor_BaseColor.jpg', 'T_Mayk_Armor_Normal.jpg', 'T_Mayk_Armor_ORM.jpg', 'T_Mayk_Cloth_BaseColor.jpg', 'T_Mayk_Cloth_Normal.jpg', 'T_Mayk_Cloth_ORM.jpg', 'three.min.js', 'thumb.jpg'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(APP)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
 // login e conta (api) sempre direto no servidor, nunca guardado
 if(u.pathname.includes('/api/'))return;
 // página do jogo: tenta a versão nova primeiro, se estiver sem internet usa a guardada
 // outras páginas (login, termos) não substituem o jogo guardado
 if(r.mode==='navigate'&&!/\/(index\.html)?$/.test(u.pathname))return;
 if(r.mode==='navigate'){e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open(V).then(x=>x.put('index.html',c));return res}).catch(()=>caches.match('index.html')));return}
 // arquivos do jogo e fontes: usa o guardado e atualiza por trás
 if(u.origin===location.origin||/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){
  e.respondWith(caches.match(r).then(hit=>{const net=fetch(r).then(res=>{if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(V).then(x=>x.put(r,c))}return res}).catch(()=>hit);return hit||net}))}
});
