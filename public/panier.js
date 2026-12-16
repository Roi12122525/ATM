const CLE_PANIER='panier_tissus_v3';
const CLE_ATTENTE='panier_en_attente';
function getPanier(){try{return JSON.parse(localStorage.getItem(CLE_PANIER)||'[]')}catch{return[]}}
function setPanier(p){localStorage.setItem(CLE_PANIER,JSON.stringify(p));mettreAJourCompteur()}

async function estConnecte(){try{return (await fetch('/api/clients/me')).ok}catch{return false}}
function pageCourante(){return (location.pathname.split('/').pop()||'index.html')+location.search+location.hash}
function versConnexion(){location.href='connexion.html?redirect='+encodeURIComponent(pageCourante())}

// Porte d'entrée : vérifie la connexion avant d'ajouter
async function ajouterAuPanier(t,bouton){
 if(!(await estConnecte())){
  try{sessionStorage.setItem(CLE_ATTENTE,JSON.stringify({id:t.id,nom:t.nom,prix:t.prix,prix_final:t.prix_final,image:t.image}))}catch{}
  showToast('Connectez-vous pour ajouter au panier');
  setTimeout(versConnexion,900);
  return;
 }
 ajouterLocal(t,bouton);
}
function ajouterLocal(t,bouton){
 const p=getPanier(),ex=p.find(i=>i.id===t.id),prix=Number(t.prix_final??t.prix)||0;
 if(ex)ex.quantite++;else p.push({id:t.id,nom:t.nom,prix,image:t.image,quantite:1});
 setPanier(p);showToast('Produit ajouté au panier');
 if(bouton){const old=bouton.textContent;bouton.textContent='✓ Ajouté';bouton.classList.add('ajoute');setTimeout(()=>{bouton.textContent=old;bouton.classList.remove('ajoute')},1200)}
}

function retirerDuPanier(id){setPanier(getPanier().filter(i=>i.id!==id))}
function changerQuantite(id,delta){const p=getPanier(),i=p.find(x=>x.id===id);if(!i)return;i.quantite+=delta;if(i.quantite<=0)return retirerDuPanier(id);setPanier(p)}
function viderPanier(){localStorage.removeItem(CLE_PANIER);mettreAJourCompteur()}
function compterArticles(){return getPanier().reduce((t,i)=>t+i.quantite,0)}
function calculerTotal(){return getPanier().reduce((t,i)=>t+(Number(i.prix)||0)*i.quantite,0)}
function formaterPrix(n){return new Intl.NumberFormat('fr-FR').format(Number(n)||0)+' FCFA'}
function mettreAJourCompteur(){document.querySelectorAll('#compteur-panier').forEach(c=>c.textContent=compterArticles())}
function showToast(text){const t=document.getElementById('toast');if(!t)return;t.textContent=text;t.classList.add('show');clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>t.classList.remove('show'),2200)}

document.addEventListener('DOMContentLoaded',async()=>{
 mettreAJourCompteur();
 const raw=sessionStorage.getItem(CLE_ATTENTE);
 if(!raw)return;
 sessionStorage.removeItem(CLE_ATTENTE);
 if(await estConnecte()){try{ajouterLocal(JSON.parse(raw))}catch{}}
});