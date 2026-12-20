(function(){
'use strict';
const root=document.documentElement,key='generator11prof.site-theme.v1';
if(location.hash.startsWith('#student='))return;
try{root.dataset.siteTheme=localStorage.getItem(key)==='light'?'light':'dark';}catch(e){root.dataset.siteTheme='dark';}
const css=document.createElement('style');css.textContent=`
@media screen {
.site-theme-switch{position:fixed;top:12px;right:12px;z-index:2147483647;display:inline-flex;align-items:center;gap:7px;padding:9px 12px;border:1px solid #a56e32;border-radius:24px;background:#29231e;color:#ffd69c;font:600 13px/1.2 'Segoe UI',Arial,sans-serif;cursor:pointer;box-shadow:0 4px 16px #0002;}
.site-theme-switch:focus-visible{outline:3px solid #bf8c45;outline-offset:3px}
body.auth-locked>.site-theme-switch{display:inline-flex!important}
#passwordGate .site-theme-switch{position:fixed}
html[data-site-theme=light]{color-scheme:light;--orange:#ae651e;--border:#d8c5a7;--ink:#39332d;}
html[data-site-theme=light] body,html[data-site-theme=light] #passwordGate{background:radial-gradient(ellipse at 10% 0%,#f3dfbe 0%,transparent 48%),radial-gradient(ellipse at 90% 90%,#e8dfd0 0%,transparent 50%),#faf7f1!important;color:#39332d!important;}
html[data-site-theme=light] .generator-starfield{opacity:.18;background:none}
html[data-site-theme=light] .sidebar,html[data-site-theme=light] .main-content,html[data-site-theme=light] .panel,html[data-site-theme=light] .password-gate-card{background:linear-gradient(145deg,#fffdf9,#f8f3e9)!important;color:#39332d!important;border-color:#d8c5a7!important;box-shadow:0 12px 35px #80613b15!important;}
html[data-site-theme=light] .task-row,html[data-site-theme=light] .task-total-panel{background:#f7f0e5!important;color:#39332d!important;border-color:#c79a5a;}
html[data-site-theme=light] .random-variant-panel,html[data-site-theme=light] .ege-variant-switch{background:#fff4df!important;color:#53402e!important;border-color:#d8b47d!important;}
html[data-site-theme=light] :is(.main-content,.sidebar,.panel,#passwordGate)>:is(h1,h2),html[data-site-theme=light] .header h1,html[data-site-theme=light] #passwordGate :is(.gate-main-title,.password-gate-title),html[data-site-theme=light] .random-variant-panel-title,html[data-site-theme=light] .task-total-text,html[data-site-theme=light] .extra-task-title,html[data-site-theme=light] .ege-variant-count-label{color:#925118!important;}
html[data-site-theme=light] :is(.sub,.brand,.panel p,.free-modes legend,#variantStatus,.proto-item,.random-variant-panel-note,.ege-fast-manual-tip,.ege-manual-hint,.password-gate-text,.password-gate-remember,.password-gate-note),html[data-site-theme=light] #passwordGate :is(.gate-main-subtitle,.gate-caption,.gate-brand,.gate-back){color:#675b4e!important;}
html[data-site-theme=light] :is(.nav a,.social-btn,.btn-generate,.task-total-reset,.count-btn,.outline,.instruction-small-btn),html[data-site-theme=light] #passwordGate :is(.gate-top-link,.gate-option-outline,.gate-option-video){background:#fffaf1!important;color:#925118!important;border-color:#c49b65!important;}
html[data-site-theme=light] :is(.btn-generate,.social-btn,.outline,.nav a,.count-btn):hover{background:#f0dfc5!important;color:#693b13!important;}
html[data-site-theme=light] :is(.primary,.btn-random-variant,.task-total-jump,.password-gate-submit),html[data-site-theme=light] #passwordGate .gate-option-primary{background:#c88d43!important;color:#241b11!important;border-color:#b97a34!important;}
html[data-site-theme=light] :is(.theme-select,.task-row input[type=number],#ege-variant-count,.ege-variant-switch select,.btn-settings){background:#fffdf8!important;color:#684421!important;border-color:#cbb99f!important;}
html[data-site-theme=light] .task-row [style*="color: #bbb"],html[data-site-theme=light] .main-content>div[style*="color: #bbb"],html[data-site-theme=light] .sidebar [style*="color: #bbb"],html[data-site-theme=light] .sidebar [style*="color: #ddd"],html[data-site-theme=light] .task-row [style*="color: #888"]{color:#675b4e!important;}
html[data-site-theme=light] .sidebar [style*="background: #2a2a2a"]{background:#f2ecdf!important;}
html[data-site-theme=light] .proto-select-all,html[data-site-theme=light] .ege-manual-hint a{color:#925118!important;}
html[data-site-theme=light] .error,html[data-site-theme=light] .password-gate-error{color:#a42626!important;}
html[data-site-theme=light] .site-theme-switch{background:#fffaf1;color:#805021;border-color:#c49b65}
html[data-site-theme=light] .upgrade{border-color:#d8c5a7}
html[data-site-theme=light] .paper .outline{color:#925118!important}
@media(max-width:800px){body:not(.auth-locked){padding-top:60px!important}#passwordGate{padding-top:60px!important}.site-theme-switch{top:8px;right:8px;}}
}
@media print{.site-theme-switch{display:none!important}}
`;document.head.append(css);
function init(){
 const button=document.createElement('button');button.type='button';button.className='site-theme-switch';
 function update(){const light=root.dataset.siteTheme==='light';button.textContent=light?'☾ Тёмная тема':'☀ Светлая тема';button.setAttribute('aria-label',light?'Включить тёмную тему':'Включить светлую тему');button.setAttribute('aria-pressed',String(light));}
 button.addEventListener('click',()=>{root.dataset.siteTheme=root.dataset.siteTheme==='light'?'dark':'light';try{localStorage.setItem(key,root.dataset.siteTheme);}catch(e){}update();});
 window.addEventListener('storage',e=>{if(e.key===key){root.dataset.siteTheme=e.newValue==='light'?'light':'dark';update();}});
 document.body.append(button);update();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();