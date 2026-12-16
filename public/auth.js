const $=id=>document.getElementById(id);
$('show-register').onclick=()=>{$('login-box').style.display='none';$('register-box').style.display='block'};
$('show-login').onclick=()=>{$('login-box').style.display='block';$('register-box').style.display='none'};

// Page de retour : uniquement une page de ce site (évite les redirections vers un site extérieur)
function destination(){
 const r=new URLSearchParams(location.search).get('redirect')||'';
 return /^[\w-]+\.html([?#].*)?$/.test(r)?r:'compte.html';
}

$('login-form').onsubmit=async e=>{e.preventDefault();await send('/api/clients/login',{identifiant:$('identifiant').value,password:$('password').value},$('msg'))};
$('register-form').onsubmit=async e=>{e.preventDefault();await send('/api/clients/register',{nom:$('rnom').value,telephone:$('rtel').value,email:$('remail').value,password:$('rpass').value},$('rmsg'))};

async function send(url,body,msg){
 msg.textContent='';
 try{
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(d.erreur||'Erreur');
  location.href=destination();
 }catch(e){msg.textContent=e.message}
}