(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const status = msg => { if(el('ege-link-share-status')) el('ege-link-share-status').textContent=msg; };
  let busy=false;
  window.egeShowStudentLink=async () => {
    if(busy)return;busy=true;
    const box=el('ege-link-share-box'), field=el('ege-link-share-url'), open=el('ege-link-open');
    try {
      box.style.display='block';field.value='';open.hidden=true;open.removeAttribute('href');
      status('Подготавливаем отдельный вариант…');
      const html=await window.downloadStudentHTML(true);
      if(typeof html!=='string')throw new Error('Сначала сгенерируйте вариант. Если не получилось, скачайте HTML.');
      const response=await fetch('/publish',{method:'POST',headers:{'Content-Type':'text/html; charset=UTF-8','X-EGE-CSRF':window.__REG_CSRF},body:html,credentials:'same-origin'});
      if(!response.ok)throw new Error((await response.text()).slice(0,200));
      const data=await response.json();if(!/^\/student\/[a-f0-9]{48}$/.test(data.url))throw new Error('Некорректная ссылка.');
      field.value=new URL(data.url,location.origin).href;open.href=field.value;open.hidden=false;status('Ссылка готова. Действует 21 день.');
      box.scrollIntoView({behavior:'smooth',block:'nearest'});
    } catch(e){status(e.message||'Не удалось создать ссылку.');}finally{busy=false;}
  };
  window.egeCopyStudentLink=async()=>{
    const value=el('ege-link-share-url').value;if(!value){status('Сначала создайте ссылку.');return;}
    try{await navigator.clipboard.writeText(value);status('Ссылка скопирована.');}catch{status('Откройте вариант и скопируйте адрес из браузера.');}
  };
})();
