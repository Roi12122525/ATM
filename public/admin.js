let produits = [], commandes = [], modeEdit = null, adminRole = '';
const $ = id => document.getElementById(id);
const labels = { en_attente: 'En attente', confirmee: 'Confirmée', preparation: 'En préparation', livraison: 'En livraison', livree: 'Livrée', terminee: 'Terminée', annulee: 'Annulée' };

async function api(url, opt = {}) {
  const r = await fetch(url, opt);
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { afficherLogin(); throw Error('Session expirée') }
  if (!r.ok) throw Error(d.erreur || 'Erreur serveur');
  return d;
}

async function verifier() {
  try {
    const m = await api('/api/admin/me');
    appliquerRoleAdmin(m.nom, m.role);
    afficherApp();
    await refreshAll();
  } catch { }
}

function appliquerRoleAdmin(nom, role) {
  adminRole = role;
  const libelleRole = role === 'super_admin' ? 'Super Admin' : 'Gestionnaire';
  $('admin-name').textContent = `${nom} · ${libelleRole}`;
  document.querySelectorAll('.super-only').forEach(x => {
    x.style.display = role === 'super_admin' ? 'inline-flex' : 'none';
  });
}

function afficherApp() { $('login-view').style.display = 'none'; $('app-view').style.display = 'block' }
function afficherLogin() { $('login-view').style.display = 'block'; $('app-view').style.display = 'none' }

$('login-form').onsubmit = async e => {
  e.preventDefault();
  try {
    const d = await api('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiant: $('admin-identifiant').value, password: $('admin-password').value })
    });
    $('admin-password').value = '';
    appliquerRoleAdmin(d.admin.nom, d.admin.role);
    afficherApp();
    await refreshAll();
  } catch (x) { $('login-message').textContent = x.message }
};

$('logout').onclick = async () => { try { await api('/api/admin/logout', { method: 'POST' }) } finally { afficherLogin() } };

document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  document.querySelectorAll('main section[id^=tab-]').forEach(x => x.style.display = 'none');
  $('tab-' + b.dataset.tab).style.display = 'block';
  if (b.dataset.tab === 'commandes') chargerCommandes();
  if (b.dataset.tab === 'clients') chargerClients();
  if (b.dataset.tab === 'admins') chargerAdmins();
  if (b.dataset.tab === 'securite') $('security-message').textContent = '';
});

async function refreshAll() { await Promise.all([chargerStats(), chargerProduits(), chargerCommandes(), chargerCategories()]) }

async function chargerStats() {
  const s = await api('/api/admin/stats');
  $('stats').innerHTML = `<div class="stat"><span>Produits actifs</span><strong>${s.produits}</strong></div><div class="stat"><span>Stock disponible</span><strong>${s.stock}</strong></div><div class="stat"><span>Commandes</span><strong>${s.commandes}</strong></div><div class="stat"><span>Ventes</span><strong>${fmt(s.ventes)}</strong></div><div class="stat"><span>Clients</span><strong>${s.clients}</strong></div><div class="stat"><span>Stock faible</span><strong>${s.rupture}</strong></div>`;
  $('order-counts').innerHTML = Object.entries(s.counts).map(([k, v]) => `<button class="count-card" data-status="${k}"><span>${labels[k]}</span><strong>${v}</strong></button>`).join('');
  document.querySelectorAll('.count-card').forEach(b => b.onclick = () => {
    document.querySelector('.tab[data-tab=commandes]').click();
    $('order-filter').value = b.dataset.status;
    renderCommandes();
  });
}

async function chargerProduits() { produits = await api('/api/admin/produits'); renderProduits() }

function renderProduits() {
  const q = ($('product-search').value || '').toLowerCase();
  const list = produits.filter(p => (p.nom + ' ' + p.categorie + ' ' + p.reference).toLowerCase().includes(q));
  $('liste-admin').innerHTML = list.length ? list.map(p => `<div class="admin-product"><img src="${ea(p.image) || 'https://via.placeholder.com/80?text=Tissu'}"><div class="grow"><strong>${e(p.nom)}</strong><div>${fmt(p.prix_final)} ${p.promotion_prix ? `<del class="muted">${fmt(p.prix)}</del>` : ''} · ${e(p.categorie)}</div><small>Réf. ${e(p.reference || '—')} · ${p.stock > 0 ? p.stock + ' en stock' : 'stock non géré'} · ${p.actif ? 'Visible' : 'Masqué'}</small></div><div class="admin-buttons"><button class="edit" onclick="editer(${p.id})">Modifier</button><button class="delete" onclick="supprimerProduit(${p.id})">Supprimer</button></div></div>`).join('') : '<p>Aucun produit.</p>';
}
$('product-search').oninput = renderProduits;

function editer(id) {
  const p = produits.find(x => x.id === id);
  if (!p) return;
  modeEdit = id;
  ['nom', 'categorie', 'prix', 'promotion_prix', 'stock', 'couleur', 'reference', 'image', 'description'].forEach(k => $(k).value = p[k] ?? '');
  $('est_nouveau').checked = !!p.est_nouveau;
  $('actif').checked = !!p.actif;
  $('save-product').textContent = '✓ Enregistrer';
  $('cancel-edit').style.display = 'inline-flex';
  // Aperçu de l'image si présente
  const preview = $('image-preview');
  if (preview && p.image) { preview.src = p.image; preview.style.display = 'block'; }
  scrollTo({ top: 0, behavior: 'smooth' });
}

$('cancel-edit').onclick = () => {
  modeEdit = null;
  $('form-tissu').reset();
  $('actif').checked = true;
  $('save-product').textContent = '＋ Ajouter le produit';
  $('cancel-edit').style.display = 'none';
  // Reset l'aperçu et le statut
  const preview = $('image-preview'); if (preview) preview.style.display = 'none';
  const status = $('upload-status'); if (status) status.textContent = '';
};

$('form-tissu').onsubmit = async e => {
  e.preventDefault();
  const data = {
    nom: $('nom').value, description: $('description').value, prix: $('prix').value,
    promotion_prix: $('promotion_prix').value, categorie: $('categorie').value,
    image: $('image').value, stock: $('stock').value, couleur: $('couleur').value,
    reference: $('reference').value, est_nouveau: $('est_nouveau').checked, actif: $('actif').checked
  };
  try {
    await api(modeEdit ? '/api/tissus/' + modeEdit : '/api/tissus', {
      method: modeEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    $('cancel-edit').click();
    $('message').textContent = '✓ Enregistré';
    await refreshAll();
    setTimeout(() => $('message').textContent = '', 2000);
  } catch (x) { $('message').textContent = x.message }
};

async function supprimerProduit(id) {
  if (!confirm('Supprimer ce produit ?')) return;
  try { await api('/api/tissus/' + id, { method: 'DELETE' }); await refreshAll() } catch (x) { alert(x.message) }
}

$('order-filter').onchange = renderCommandes;
async function chargerCommandes() {
  commandes = await api('/api/admin/commandes');
  renderCommandes();
}

function renderCommandes() {
  const filter = $('order-filter').value;
  const list = commandes.filter(c => !filter || c.statut === filter);
  $('liste-commandes').innerHTML = list.length ? list.map(commandeHTML).join('') : '<p>Aucune commande dans cette catégorie.</p>';
}

function commandeHTML(c) {
  let a = []; try { a = JSON.parse(c.articles) } catch { }
  return `<article class="commande"><div class="entete"><div><strong>#${c.id} — ${e(c.nom_client)}</strong><br><small>${new Date(c.date_commande).toLocaleString('fr-FR')}</small></div><span class="status-pill ${c.statut}">${labels[c.statut]}</span></div><div class="order-contact">📞 ${e(c.telephone)} · 📍 ${e(c.adresse)}${c.ville ? ', ' + e(c.ville) : ''}</div>${c.notes ? `<p>📝 ${e(c.notes)}</p>` : ''}<details><summary>${a.length} article(s) — ${fmt(c.total)}</summary><ul>${a.map(x => `<li>${e(x.nom)} × ${x.quantite} — ${fmt(x.prix * x.quantite)}</li>`).join('')}</ul></details><div class="status-actions"><select onchange="changerStatut(${c.id},this.value)">${Object.entries(labels).map(([k, v]) => `<option value="${k}" ${c.statut === k ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="admin-btn danger" onclick="supprimerCommande(${c.id})">Supprimer</button></div></article>`;
}


async function changerStatut(id, statut) {
  try {
    await api('/api/admin/commandes/' + id + '/statut', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statut })
    });

    await refreshAll();
  } catch (x) {
    alert(x.message);
  }
}


async function supprimerCommande(id) {
  if (!confirm('Supprimer cette commande ?')) return;
  try { await api('/api/admin/commandes/' + id, { method: 'DELETE' }); await refreshAll() } catch (x) { alert(x.message) }
}

async function chargerCategories() {
  const list = await api('/api/admin/categories');
  $('liste-categories').innerHTML = list.length ? list.map(c => `<div class="client-row"><div><strong>${e(c.categorie)}</strong><div class="muted">${c.n} produit(s)</div></div><button class="admin-btn danger" onclick="supprimerCategorie(${c.id})">Supprimer</button></div>`).join('') : '<p>Aucune catégorie.</p>';
}

$('category-form').onsubmit = async ev => {
  ev.preventDefault();
  try {
    await api('/api/admin/categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nom: $('cat-name').value }) });
    ev.target.reset();
    await chargerCategories();
    await refreshAll();
  } catch (x) { alert(x.message) }
};

async function supprimerCategorie(id) {
  if (!confirm('Supprimer cette catégorie ?')) return;
  try { await api('/api/admin/categories/' + id, { method: 'DELETE' }); await chargerCategories(); await refreshAll() } catch (x) { alert(x.message) }
}

async function chargerClients() {
  const list = await api('/api/admin/clients');
  $('liste-clients').innerHTML = list.length ? list.map(c => `<div class="client-row"><div><strong>${e(c.nom)}</strong><div class="muted">📞 ${e(c.telephone)}${c.email ? ' · ' + e(c.email) : ''}</div></div><div>${c.commandes} commande(s) · ${fmt(c.depense)}</div><button class="admin-btn ${c.actif ? 'danger' : 'success'}" onclick="toggleClient(${c.id},${c.actif ? 0 : 1})">${c.actif ? 'Désactiver' : 'Activer'}</button></div>`).join('') : '<p>Aucun client.</p>';
}

async function toggleClient(id, actif) {
  await api('/api/admin/clients/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actif }) });
  chargerClients();
}

async function chargerAdmins() {
  if (adminRole !== 'super_admin') return;
  const list = await api('/api/admin/admins');
  $('liste-admins').innerHTML = '<div class="admin-list">' + list.map(a => `<div class="client-row"><div><strong>${e(a.nom)}</strong><div class="muted">${e(a.identifiant)} · ${a.role}</div></div><button class="admin-btn ${a.actif ? 'danger' : 'success'}" onclick="toggleAdmin(${a.id},${a.actif ? 0 : 1})">${a.actif ? 'Désactiver' : 'Activer'}</button></div>`).join('') + '</div>';
}

$('admin-form').onsubmit = async e => {
  e.preventDefault();
  try {
    await api('/api/admin/admins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nom: $('an').value, identifiant: $('ai').value, password: $('ap').value, role: $('ar').value }) });
    e.target.reset();
    chargerAdmins();
  } catch (x) { alert(x.message) }
};

async function toggleAdmin(id, actif) {
  await api('/api/admin/admins/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actif }) });
  chargerAdmins();
}

function e(v) { const d = document.createElement('div'); d.textContent = v ?? ''; return d.innerHTML }
function ea(v) { return String(v ?? '').replace(/"/g, '&quot;') }
function fmt(n) { return new Intl.NumberFormat('fr-FR').format(Number(n) || 0) + ' FCFA' }

verifier();

$('admin-password-form').onsubmit = async ev => {
  ev.preventDefault();
  const msg = $('security-message'); msg.textContent = '';
  const next = $('new-admin-password').value;
  if (next !== $('confirm-admin-password').value) { msg.textContent = 'Les deux nouveaux mots de passe ne correspondent pas.'; return }
  try {
    await api('/api/admin/password', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ancien_mot_de_passe: $('old-admin-password').value, nouveau_mot_de_passe: next }) });
    msg.textContent = 'Mot de passe changé. Reconnexion nécessaire...';
    setTimeout(afficherLogin, 700);
  } catch (x) { msg.textContent = x.message }
};

/* ============================================================
   CLOUDINARY — Upload d'images depuis l'admin
   ============================================================ */
(function initCloudinary() {
  const CLOUD_NAME = 'f8wzhprd';              // ← votre cloud name
  const UPLOAD_PRESET = 'tissus_preset';   // ← nom du preset UNSIGNED créé sur Cloudinary

  const btn = document.getElementById('upload-image-btn');
  const inputImage = document.getElementById('image');
  const status = document.getElementById('upload-status');
  const preview = document.getElementById('image-preview');

  if (!btn || !inputImage) return; // sécurité

  // Aperçu si URL tapée manuellement
  inputImage.addEventListener('change', () => {
    const url = inputImage.value.trim();
    if (url) { preview.src = url; preview.style.display = 'block'; }
    else { preview.style.display = 'none'; }
  });

  if (typeof cloudinary === 'undefined') {
    btn.disabled = true;
    status.textContent = "⚠️ Widget Cloudinary non chargé.";
    return;
  }

  const widget = cloudinary.createUploadWidget(
    {
      cloudName: CLOUD_NAME,
      uploadPreset: UPLOAD_PRESET,
      sources: ['local', 'url', 'camera'],
      multiple: false,
      maxFileSize: 5000000, // 5 Mo
      clientAllowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
     // folder: 'tissus',
      language: 'fr'
    },
    (error, result) => {
     if (error) {
  console.error('[Cloudinary]', error);
  const msg = error.statusText || error.message || (typeof error === 'string' ? error : 'inconnue');
  status.textContent = '❌ Erreur upload : ' + msg;
  return;
}
      if (result && result.event === 'upload') {
        status.textContent = '⏳ Upload en cours...';
      }
      if (result && result.event === 'success') {
        const url = result.info.secure_url;
        inputImage.value = url;
        preview.src = url;
        preview.style.display = 'block';
        status.textContent = '✅ Image uploadée avec succès !';
        setTimeout(() => { status.textContent = ''; }, 3000);
      }
    }
  );

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    widget.open();
  });
})();