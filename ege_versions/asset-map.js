// Loaded only in a preserved student version. The map addresses immutable files.
(function(){
  const root = new URL(window.__EGE_RELEASE.root);
  const here = new URL('./',location.href);
  const files = window.__EGE_ARCHIVE_FILES;
  function map(value){
    if (!value || /^(?:data:|blob:|#|javascript:|mailto:|tel:)/i.test(value.trim())) return value;
    let u; try {u = new URL(value,root);} catch(e){return value;}
    if (u.origin !== root.origin) return value;
    let path;
    if (u.pathname.startsWith(here.pathname)) path = u.pathname.slice(here.pathname.length);
    else if (u.pathname.startsWith(root.pathname)) path = u.pathname.slice(root.pathname.length);
    else return value;
    try {path=decodeURIComponent(path);} catch(e){return value;}
    if (!Object.prototype.hasOwnProperty.call(files,path)) return value;
    const mapped=new URL(files[path],root); mapped.hash=u.hash; return mapped.href;
  }
  function css(s){return s.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi,(whole,a,b,c)=>{
    const val=a??b??c; const next=map(val); return next===val?whole:'url("'+next.replace(/"/g,'%22')+'")';
  });}
  window.__EGE_REWRITE_STUDENT = function(html){
    const doc=new DOMParser().parseFromString(html,'text/html');
    const base=doc.querySelector('base');if(base)base.href=root.href;
    for(const node of doc.querySelectorAll('[src],[href],[xlink\\:href],[poster],[style],[srcset]')){
      for(const name of ['src','href','xlink:href','poster']) if(node.hasAttribute(name)&&node.tagName!=='BASE') node.setAttribute(name,map(node.getAttribute(name)));
      if(node.hasAttribute('style'))node.setAttribute('style',css(node.getAttribute('style')));
      const srcset=node.getAttribute('srcset');
      if(srcset&&!/data:/i.test(srcset)) node.setAttribute('srcset',srcset.split(',').map(part=>part.replace(/^(\s*)(\S+)/,(whole,space,url)=>space+map(url))).join(','));
    }
    for(const node of doc.querySelectorAll('style'))node.textContent=css(node.textContent);
    // Scope the mobile fix to the final pupil document, not the teacher UI or PDF.
    for (const diagram of doc.querySelectorAll('.generated-task-block .generated-task-diagram')) {
      const row=diagram.parentElement;
      if(row && row.children.length>=3 && row.lastElementChild.querySelector('.task-copy')){
        row.classList.add('ege-mobile-diagram-row');
        row.lastElementChild.classList.add('ege-mobile-task-content');
        if(row.parentElement)row.parentElement.classList.add('ege-mobile-task-outer');
      }
    }
    const mobile=doc.createElement('style');
    mobile.textContent=`
      @media screen and (max-width:760px) {
        html,body {width:100%!important;max-width:100%!important;margin:0!important;}
        .theme-wrapper,.paper {box-sizing:border-box!important;width:100%!important;max-width:100%!important;min-width:0!important;}
        .generated-task-block {width:100%!important;box-sizing:border-box!important;min-width:0!important;}
        .ege-mobile-task-outer {display:block!important;width:100%!important;min-width:0!important;}
        .ege-mobile-diagram-row {display:grid!important;grid-template-columns:minmax(0,1fr)!important;width:100%!important;max-width:100%!important;gap:10px!important;min-width:0!important;}
        .ege-mobile-diagram-row > * {min-width:0!important;max-width:100%!important;box-sizing:border-box!important;}
        .ege-mobile-diagram-row > .generated-task-diagram {width:100%!important;max-width:100%!important;min-width:0!important;padding:8px!important;text-align:center;}
        .ege-mobile-diagram-row > .generated-task-diagram img,
        .ege-mobile-diagram-row > .generated-task-diagram svg {max-width:100%!important;height:auto!important;object-fit:contain;}
        .ege-mobile-task-content,.ege-mobile-task-content .task-copy {width:100%!important;max-width:100%!important;min-width:0!important;white-space:normal!important;overflow-wrap:break-word!important;word-break:normal!important;}
        .generated-task-block .task-copy mjx-container[display="true"] {display:block!important;max-width:100%!important;overflow-x:auto!important;overflow-y:hidden!important;}
        .generated-task-block .task-copy img {max-width:100%!important;height:auto!important;}
        .generated-task-block input.ans-box {min-width:0!important;max-width:100%!important;box-sizing:border-box!important;}
      }`;
    doc.head.appendChild(mobile);
    return '<!DOCTYPE html>\n'+doc.documentElement.outerHTML;
  };
})();
