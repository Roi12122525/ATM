let tousLesTissus=[],numeroWhatsApp='';
const favorisKey='favoris_tissus_v3';
function favoris(){try{return JSON.parse(localStorage.getItem(favorisKey)||'[]')}catch{return[]}}
function toggleFavori(id){let f=favoris();f=f.includes(id)?f.filter(x=>x!==id):[...f,id];localStorage.setItem(favorisKey,JSON.stringify(f));appliquerFiltres();chargerNouveautes()}
async function chargerConfig(){try{const d=await fetch('/api/config').then(r=>r.json());numeroWhatsApp=d.numero_whatsapp;const b=document.getElementById('btn-whatsapp');if(b)b.href='https://wa.me/'+numeroWhatsApp+'?text='+encodeURIComponent('Bonjour ! Je viens de la boutique ATM.')}catch{}}
async function chargerCategories(){const cats=await fetch('/api/categories').then(r=>r.json());const select=document.getElementById('filtre-categorie');const strip=document.getElementById('categories');select.innerHTML='<option value="">Toutes les catégories</option>'+cats.map(c=>`<option value="${escAttr(c.categorie)}">${esc(c.categorie)} (${c.n})</option>`).join('');strip.innerHTML='<button data-cat="">Tous</button>'+cats.map(c=>`<button data-cat="${escAttr(c.categorie)}">${esc(c.categorie)}</button>`).join('');strip.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{select.value=b.dataset.cat;document.getElementById('catalogue').scrollIntoView({behavior:'smooth'});appliquerFiltres()}))}
async function chargerTissus(){try{tousLesTissus=await fetch('/api/tissus').then(r=>r.json());await chargerCategories();await chargerNouveautes();appliquerFiltres()}catch{document.getElementById('liste-tous').innerHTML='<p>Impossible de charger les produits.</p>'}}
async function chargerNouveautes(){const c=document.getElementById('liste-nouveautes');try{const t=await fetch('/api/nouveautes').then(r=>r.json());afficherApercuProduit(t[0]||tousLesTissus[0]);c.innerHTML=t.length?t.map(x=>carteHTML(x,true)).join(''):'<p>Aucune nouveauté pour le moment.</p>';lierCartes(c)}catch{afficherApercuProduit(tousLesTissus[0]);c.innerHTML='<p>Impossible de charger les nouveautés. Vous pouvez parcourir la collection complète.</p>';}}
function afficherApercuProduit(t){
    const c=document.getElementById('apercu-produit');
    if(!c)return;
    const stack=c.parentElement;
    if(!t){c.hidden=true;c.innerHTML='';stack.classList.remove('has-product-preview');return}
    const image=t.image?`<div class="product-peek-image"><img src="${escAttr(t.image)}" alt="${escAttr(t.nom)}" loading="eager" decoding="async"></div>`:'<div class="product-peek-image product-peek-placeholder" aria-hidden="true"><span>ATM</span></div>';
    c.hidden=false;
    stack.classList.add('has-product-preview');
    c.innerHTML=`<div class="peek-windowbar"><span>APERÇU / COLLECTION</span><span aria-hidden="true">□</span></div>${image}<div class="peek-details"><p class="peek-category">${esc(t.categorie||'ATM')}</p><h2>${esc(t.nom)}</h2><p class="peek-price">${formaterPrix(t.prix_final)}</p><a href="produit.html?id=${encodeURIComponent(String(t.id))}">Voir cette pièce <span aria-hidden="true">→</span></a></div>`;
    const img=c.querySelector('img');
    if(img)img.addEventListener('error',()=>{const wrapper=img.parentElement;img.remove();wrapper.classList.add('product-peek-placeholder');wrapper.setAttribute('aria-hidden','true');wrapper.innerHTML='<span>ATM</span>'},{once:true});
}
function appliquerFiltres(){const c=document.getElementById('liste-tous');if(!c)return;const q=document.getElementById('recherche').value.toLowerCase().trim(),cat=document.getElementById('filtre-categorie').value,tri=document.getElementById('tri').value;let r=tousLesTissus.filter(t=>(!q||[t.nom,t.description,t.couleur,t.reference,t.categorie].some(v=>String(v||'').toLowerCase().includes(q)))&&(!cat||t.categorie===cat));r.sort((a,b)=>tri==='recent'?new Date(b.date_ajout)-new Date(a.date_ajout):tri==='ancien'?new Date(a.date_ajout)-new Date(b.date_ajout):tri==='prix-asc'?a.prix_final-b.prix_final:b.prix_final-a.prix_final);document.getElementById('result-count').textContent=`${r.length} article${r.length>1?'s':''}`;c.innerHTML=r.length?r.map(x=>carteHTML(x,false)).join(''):'<p>Aucun article ne correspond à votre recherche.</p>';lierCartes(c)}
function carteHTML(t,badge=false){
    const fav=favoris().includes(t.id),stock=Number(t.stock)||0,low=stock>0&&stock<=3,promo=t.promotion_prix&&t.promotion_prix<t.prix;
    const image=t.image?`<img loading="lazy" decoding="async" src="${escAttr(t.image)}" alt="">`:'<span class="product-image-placeholder" aria-hidden="true">ATM</span>';
    return `<article class="carte"><div class="carte-img"><a class="carte-image-link" href="produit.html?id=${encodeURIComponent(String(t.id))}" aria-label="Voir la pièce : ${escAttr(t.nom)}">${(badge||t.est_nouveau)?'<span class="badge-nouveau">NOUVEAU</span>':''}${promo?'<span class="badge-promo">PROMO</span>':''}${image}</a><button type="button" class="favorite ${fav?'active':''}" data-fav="${t.id}" aria-label="${fav?'Retirer des favoris':'Ajouter aux favoris'}" aria-pressed="${fav}"><svg aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 5.9l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6l1.2 1.2L12 21l7.6-7.5 1.2-1.2a5.4 5.4 0 0 0 0-7.6Z"></path></svg></button></div><div class="contenu"><span class="categorie">${esc(t.categorie||'Article')}</span><h3><a href="produit.html?id=${encodeURIComponent(String(t.id))}">${esc(t.nom)}</a></h3><p class="description">${esc(t.description||'Découvrez cette pièce de la collection ATM.')}</p><div class="price-row">${promo?`<span class="ancien-prix">${formaterPrix(t.prix)}</span>`:''}<span class="prix">${formaterPrix(t.prix_final)}</span></div><div class="stock-label ${low?'stock-low':'stock-ok'}">${stock===0?'Disponible':low?'Plus que '+stock+' disponible'+(stock>1?'s':''):stock+' en stock'}</div><button class="btn-panier" data-id="${t.id}">Ajouter au panier</button></div></article>`;
}
function lierCartes(c){c.querySelectorAll('.carte-image-link img').forEach(img=>img.addEventListener('error',()=>{const placeholder=document.createElement('span');placeholder.className='product-image-placeholder';placeholder.setAttribute('aria-hidden','true');placeholder.textContent='ATM';img.replaceWith(placeholder)},{once:true}));c.querySelectorAll('[data-fav]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();toggleFavori(Number(b.dataset.fav))}));c.querySelectorAll('.btn-panier').forEach(b=>b.addEventListener('click',()=>{const t=tousLesTissus.find(x=>x.id===Number(b.dataset.id));if(t)ajouterAuPanier(t,b)}))}
function initialiserRecit(){
    const cartes=Array.from(document.querySelectorAll('[data-story-card]'));
    const liens=Array.from(document.querySelectorAll('[data-story-link]'));
    if(!cartes.length||!liens.length)return;
    const identifiants=new Set(cartes.map(carte=>carte.id));
    function activer(id){
        const carte=cartes.find(item=>item.id===id);
        if(!carte)return false;
        cartes.forEach(item=>{const active=item===carte;item.hidden=!active;item.classList.toggle('is-active',active)});
        liens.forEach(link=>{if(link.hash==='#'+id)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current')});
        return true;
    }
    function synchroniserDepuisUrl(){
        const id=location.hash.slice(1);
        activer(identifiants.has(id)?id:'carte-manifeste');
    }
    synchroniserDepuisUrl();
    liens.forEach(link=>link.addEventListener('click',event=>{
        const id=link.hash.slice(1);
        if(!activer(id))return;
        event.preventDefault();
        if(location.hash!==link.hash)history.pushState(null,'',link.hash);
        document.getElementById(id).scrollIntoView({
            behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',
            block:'start'
        });
    }));
    window.addEventListener('popstate',synchroniserDepuisUrl);
}
function esc(v){const d=document.createElement('div');d.textContent=v??'';return d.innerHTML}function escAttr(v){return String(v??'').replace(/"/g,'&quot;')}
document.addEventListener('DOMContentLoaded',()=>{initialiserRecit();document.getElementById('recherche').addEventListener('input',appliquerFiltres);document.getElementById('filtre-categorie').addEventListener('change',appliquerFiltres);document.getElementById('tri').addEventListener('change',appliquerFiltres);const toggle=document.getElementById('menu-toggle'),nav=document.getElementById('main-nav');toggle.addEventListener('click',()=>{const open=nav.classList.toggle('open');toggle.setAttribute('aria-expanded',String(open))});nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>{nav.classList.remove('open');toggle.setAttribute('aria-expanded','false')}));chargerConfig();chargerTissus()});