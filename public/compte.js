const A=document.getElementById('account');const $=id=>document.getElementById(id);
async function api(u,o={}){const r=await fetch(u,o),d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erreur||'Erreur');return d}
async function load(){
 try{
  const u=await api('/api/clients/me'),[orders,notes]=await Promise.all([api('/api/clients/commandes'),api('/api/clients/notifications')]);
  A.innerHTML=`<div class="account-head"><div><span class="eyebrow dark">ESPACE CLIENT</span><h1 class="page-title">Bonjour ${e(u.nom)} 👋</h1><p class="muted">${e(u.telephone)}${u.email?' · '+e(u.email):''}</p></div><button id="logout" class="btn btn-outline">Déconnexion</button></div>
  <div class="account-grid"><section class="panel"><h2>📦 Mes commandes</h2>${orders.length?orders.map(order).join(''):'<p class="muted">Aucune commande pour le moment.</p>'}</section>
  <section class="panel"><h2>🔔 Notifications</h2>${notes.length?notes.map(n=>`<div class="notification ${n.lu?'read':''}"><span>${n.lu?'○':'●'}</span><div>${e(n.message)}<small>${new Date(n.date_creation).toLocaleString('fr-FR')}</small></div>${n.lu?'':'<button class="text-button mark-note" data-id="'+n.id+'">Lu</button>'}</div>`).join(''):'<p class="muted">Aucune notification.</p>'}</section></div>
  <section class="panel"><h2>👤 Mes informations</h2><form id="profile" class="form-grid"><label>Nom<input id="pn" value="${ea(u.nom)}" required></label><label>Téléphone<input id="pt" value="${ea(u.telephone)}" required></label><label>Email<input id="pe" type="email" value="${ea(u.email||'')}"></label><div><button class="btn btn-primary">Enregistrer</button> <span id="pmsg"></span></div></form></section>
  <section class="panel"><h2>🔐 Changer le mot de passe</h2><form id="password-form" class="form-grid"><label>Ancien mot de passe<input id="oldpass" type="password" required></label><label>Nouveau mot de passe<input id="newpass" type="password" minlength="8" required></label><div><button class="btn btn-primary">Changer</button> <span id="passmsg"></span></div></form></section>`;
  $('logout').onclick=async()=>{await api('/api/clients/logout',{method:'POST'});location.href='index.html'};
  $('profile').onsubmit=async ev=>{ev.preventDefault();try{await api('/api/clients/me',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({nom:$('pn').value,telephone:$('pt').value,email:$('pe').value})});$('pmsg').textContent=' ✓ Enregistré';setTimeout(load,700)}catch(x){$('pmsg').textContent=' '+x.message}};
  $('password-form').onsubmit=async ev=>{ev.preventDefault();try{await api('/api/clients/password',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ancien_mot_de_passe:$('oldpass').value,nouveau_mot_de_passe:$('newpass').value})});$('passmsg').textContent=' ✓ Mot de passe changé';ev.target.reset()}catch(x){$('passmsg').textContent=' '+x.message}};
  document.querySelectorAll('.mark-note').forEach(b=>b.onclick=async()=>{await api('/api/clients/notifications/'+b.dataset.id+'/lue',{method:'PUT'});load()});
  document.querySelectorAll('[data-confirm-reception]').forEach(button=>button.onclick=async()=>{
   const message=button.nextElementSibling;
   button.disabled=true;
   button.textContent='Confirmation en cours…';
   try{
    await api('/api/clients/commandes/'+button.dataset.confirmReception+'/confirmation',{method:'PUT'});
    await load();
   }catch(error){
    button.disabled=false;
    button.textContent='Confirmer la réception';
    if(message)message.textContent=error.message;
   }
  });
 }catch{A.innerHTML=`<div class="empty-state"><h1>Connectez-vous à votre compte</h1><p>Créez un compte pour suivre vos commandes et recevoir les notifications.</p><a class="btn btn-primary" href="connexion.html">Se connecter / Créer un compte</a></div>`}
}
function order(c){let a=[];try{a=JSON.parse(c.articles)}catch{}const steps=['en_attente','confirmee','preparation','livraison','livree','terminee'];const idx=steps.indexOf(c.statut);return `<article class="order-card"><div class="order-top"><strong>#${c.id}</strong><span class="status-pill ${c.statut}">${label(c.statut)}</span></div><div class="muted">${new Date(c.date_commande).toLocaleString('fr-FR')}</div><strong>${fmt(c.total)}</strong><details><summary>${a.length} article(s)</summary>${a.map(x=>`<div>${e(x.nom)} × ${x.quantite}</div>`).join('')}</details><div class="timeline">${steps.map((s,i)=>`<span class="${idx>=i?'done':''}">${label(s)}</span>`).join('')}</div>${c.statut==='livree'?`<button class="btn btn-primary confirm-reception" type="button" data-confirm-reception="${c.id}">Confirmer la réception</button><span class="delivery-message" role="status" aria-live="polite"></span>`:''}</article>`}
function label(s){return ({en_attente:'En attente',confirmee:'Confirmée',preparation:'En préparation',livraison:'En livraison',livree:'Livrée',terminee:'Terminée',annulee:'Annulée'})[s]||s}function e(v){const d=document.createElement('div');d.textContent=v??'';return d.innerHTML}function ea(v){return String(v??'').replace(/"/g,'&quot;')}function fmt(n){return new Intl.NumberFormat('fr-FR').format(Number(n)||0)+' FCFA'}load();