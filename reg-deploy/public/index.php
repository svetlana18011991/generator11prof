<?php
declare(strict_types=1);
// Staging only. The repository and private state must NOT be inside any document root.
ini_set('display_errors', '0');
umask(0077);
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
function stop(int $status, string $msg): never {
    http_response_code($status); header('Content-Type: text/plain; charset=UTF-8'); echo $msg; exit;
}
$home = dirname(__DIR__, 2);
$source = realpath($home . '/generator11prof-reg-test');
$state = $home . '/prof-test-state';
if (!$source || str_starts_with($source . '/', $home . '/www/') || !is_file($source . '/index.html')) stop(503, 'Закрытая папка генератора ещё не настроена.');
if (is_link($state) || (!is_dir($state) && !mkdir($state, 0700, true))) stop(503, 'Не удалось создать закрытое хранилище.');
if (!is_dir($state . '/sessions') && !mkdir($state . '/sessions', 0700)) stop(503, 'Не удалось создать хранилище сессий.');
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
$path = ltrim($path, '/');
if (strlen($path)>300 || preg_match('~(?:^|/)\.|[\\\\\x00-\x1f]~', $path)) stop(404, 'Не найдено');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (!in_array($method, ['GET','HEAD','POST'], true)) stop(405, 'Метод не поддерживается');
if (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off') stop(403, 'Откройте сайт через HTTPS.');
function locked(string $file, callable $fn): mixed {
    $f = fopen($file, 'c+'); if (!$f || !flock($f, LOCK_EX)) stop(503, 'Попробуйте позднее.');
    try { return $fn($f); } finally { flock($f, LOCK_UN); fclose($f); }
}
function writePrivate(string $path, string $value): void {
    $tmp = $path . '.' . bin2hex(random_bytes(8)) . '.tmp';
    if (file_put_contents($tmp, $value, LOCK_EX) !== strlen($value) || !rename($tmp, $path)) { @unlink($tmp); stop(503, 'Ошибка хранения.'); }
    chmod($path, 0600);
}
function normalized(string $value): string {
    if (!function_exists('mb_strtolower')) stop(503, 'На хостинге требуется расширение mbstring.');
    return mb_strtolower(preg_replace('/[\s\x{FEFF}]+/u', '', $value) ?? '', 'UTF-8');
}
function configuredHash(string $state): ?string {
    return locked($state . '/setup.lock', function() use ($state) {
        $hashFile = $state . '/password.hash'; $initial = $state . '/initial-password.txt';
        if (is_file($hashFile)) {
            if (is_file($initial)) stop(503, 'Удалите временный файл начального пароля в закрытой папке.');
            $hash = trim((string)file_get_contents($hashFile));
            return password_get_info($hash)['algo'] !== null ? $hash : null;
        }
        if (!is_file($initial)) return null;
        $value = normalized((string)file_get_contents($initial, false, null, 0, 4096));
        if (strlen($value) < 12 || strlen($value) > 72) stop(503, 'Для теста задайте пароль длиной от 12 символов (не более 72 байт).');
        $hash = password_hash($value, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT);
        writePrivate($hashFile, $hash);
        if (!unlink($initial)) stop(503, 'Удалите временный файл начального пароля в закрытой папке.');
        return $hash;
    });
}
function rateLimit(string $state): void {
    locked($state . '/rate.json', function($f) {
        $now=time(); $ip=hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
        $data=json_decode(stream_get_contents($f), true); if (!is_array($data)) $data=[];
        $data=array_values(array_filter($data, fn($v)=>is_array($v) && ($v[0]??0)>$now-900));
        $own=count(array_filter($data,fn($v)=>($v[1]??'')===$ip));
        if($own>=8 || count($data)>=80){header('Retry-After: 900');stop(429,'Слишком много попыток. Попробуйте через 15 минут.');}
        $data[]=[$now,$ip]; rewind($f); ftruncate($f,0); if(!fwrite($f,json_encode($data))) stop(503,'Попробуйте позднее.'); fflush($f);
    });
}
function csrf(): string { return $_SESSION['csrf'] ??= bin2hex(random_bytes(32)); }
function checkCsrf(string $provided): void { if (!hash_equals(csrf(),$provided)) stop(403,'Обновите страницу и повторите действие.'); }
function sendJson(array $value): never {header('Content-Type: application/json; charset=UTF-8');echo json_encode($value,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);exit;}
// All credentials and sessions are server-side. No password-derived client state.
ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');ini_set('session.use_trans_sid','0');
ini_set('session.gc_maxlifetime','2592000');ini_set('session.gc_probability','1');ini_set('session.gc_divisor','100');
session_save_path($state . '/sessions');session_name('__Host-EGEProfTest');
session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax']);
if (!session_start()) stop(503,'Сессия недоступна.');
$hash = configuredHash($state);
$access = $hash !== null && ($_SESSION['expires']??0)>time() && hash_equals(hash('sha256',$hash),(string)($_SESSION['credential_version']??''));
$loginError = '';
if ($method==='POST' && in_array($path,['','index.php','index.html'],true)) {
    checkCsrf((string)($_POST['csrf']??''));
    if (($_POST['action']??'')==='logout') {
        $_SESSION=[];session_destroy();setcookie(session_name(),'', ['expires'=>time()-3600,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax']);header('Location: /?start=1',true,303);exit;
    }
    if (($_POST['action']??'')!=='login') stop(400,'Неизвестное действие.');
    if (!$hash) stop(503,'Тестовый пароль ещё не настроен.');
    rateLimit($state);
    $raw=$_POST['password']??null;
    $value=is_string($raw)&&strlen($raw)<=4096?normalized($raw):'';
    if (strlen($value)<=72 && password_verify($value,$hash)) {
        session_regenerate_id(true);$_SESSION=[];
        $remember=($_POST['remember']??'')==='1';
        $_SESSION['expires']=time()+($remember?2592000:43200);$_SESSION['credential_version']=hash('sha256',$hash);csrf();
        setcookie(session_name(),session_id(),['expires'=>$remember?$_SESSION['expires']:0,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax']);
        session_write_close();header('Location: /',true,303);exit;
    }
    $loginError='Пароль не подошёл. Проверьте ввод и попробуйте ещё раз.';
}
// A pupil receives a single rendered worksheet, never the bank. 21-day random URLs.
$works=$state.'/works';
if ($path==='publish') {
    if($method!=='POST'||!$access) stop(403,'Требуется вход в полную версию.');
    checkCsrf((string)($_SERVER['HTTP_X_EGE_CSRF']??''));session_write_close();
    if(!is_dir($works)&&!mkdir($works,0700))stop(503,'Хранилище недоступно.');
    $max=16*1024*1024;
    if((int)($_SERVER['CONTENT_LENGTH']??0)>$max)stop(413,'Вариант слишком большой. Скачайте HTML вместо ссылки.');
    $html=file_get_contents('php://input',false,null,0,$max+1);
    if(!$html||strlen($html)>$max||!str_starts_with($html,'<!DOCTYPE html>'))stop(400,'Некорректный вариант.');
    $id=locked($state.'/works.lock',function()use($works,$html){
        $size=0;foreach(glob($works.'/*.html')?:[] as $f){if(filemtime($f)<time()-1814400){@unlink($f);}else{$size+=filesize($f);}}
        if($size+strlen($html)>512*1024*1024)stop(507,'Хранилище заполнено. Скачайте HTML.');
        $id=bin2hex(random_bytes(24));writePrivate($works.'/'.$id.'.html',$html);return $id;
    });sendJson(['url'=>'/student/'.$id]);
}
if(preg_match('~^student/([a-f0-9]{48})$~D',$path,$m)){
    session_write_close();if(!in_array($method,['GET','HEAD'],true))stop(405,'Метод не поддерживается');
    $file=$works.'/'.$m[1].'.html';if(!is_file($file)||filemtime($file)<time()-1814400)stop(404,'Ссылка не найдена или истекла. Попросите учителя отправить новую.');
    // Opaque origin prevents uploaded active HTML accessing teacher sessions or resources.
    header("Content-Security-Policy: sandbox allow-scripts allow-downloads; default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob: https:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
    header('Content-Type: text/html; charset=UTF-8');if($method!=='HEAD')readfile($file);exit;
}
if(!in_array($method,['GET','HEAD'],true)&&!$loginError)stop(405,'Метод не поддерживается');
$token=csrf();session_write_close();
if(in_array($path,['','index.php','index.html'],true)){
    $original=file_get_contents($source.'/index.html');
    if(!$original)stop(503,'Генератор недоступен.');
    $gateStart=strpos($original,'<div id="passwordGate"');
    $gateEnd=$gateStart===false?false:strpos($original,'<p class="gate-brand">',$gateStart);
    $gateEnd=$gateEnd===false?false:strpos($original,'</div>',$gateEnd);
    if($gateStart===false||$gateEnd===false)stop(503,'Структура стартового экрана изменилась.');
    $gateEnd+=6;
    header('Content-Type: text/html; charset=UTF-8');
    if($access&&($_GET['start']??'')!=='1'){
        $html=substr($original,0,$gateStart).substr($original,$gateEnd);
        $html=str_replace('<body class="auth-locked">','<body>',$html);
        $html=preg_replace('~<script id="password-gate-script">.*?</script>~s','',$html,1,$count);
        if($count!==1||str_contains($html,'PASSWORD_HASH'))stop(503,'Не удалось удалить старую проверку.');
        $html=preg_replace('~<script defer src="link_trial\.js[^" ]*"></script>~','',$html,1,$count);
        if($count!==1)stop(503,'Не удалось заменить механизм ученических ссылок.');
        $html=preg_replace('~<script>if \(location\.hash\.startsWith\(.*?</script>~s','',$html,1);
        $json=json_encode($token,JSON_HEX_TAG|JSON_THROW_ON_ERROR);
        $html=str_replace('</body>', '<form method="post" action="/"><input type="hidden" name="action" value="logout"><input type="hidden" name="csrf" value="'.htmlspecialchars($token).'"/><button type="submit" style="position:fixed;bottom:8px;right:8px;z-index:1000">Выйти</button></form><script>window.__REG_CSRF='.$json.';</script><script defer src="reg-student.js"></script></body>',$html);
        // Shared hosting cannot reliably serve every bank file in parallel.
        // Preload small groups while the HTML parser is still active,
        // so their existing DOMContentLoaded listeners run normally.
        $scripts=[];
        $html=preg_replace_callback('~<script defer src="([^"<>]+)"></script>~',function($m)use(&$scripts){$scripts[]=$m[1];return '';},$html);
        $scriptList=json_encode($scripts,JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT|JSON_THROW_ON_ERROR);
        $loader=<<<'JS'
<div id="reg-load-status" role="status" style="position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#29231d;color:#ffb55e;border:1px solid #ff9800;border-radius:10px;padding:12px 18px;text-align:center;max-width:85vw">Загружаем банк заданий…</div>
<script>
(function(list){
  var i=0, failed=[], status=document.getElementById('reg-load-status');
  window.__regFailed=function(src){failed.push(src);};
  window.__regNextScript=function(){
    if(i===list.length){
      if(failed.length){status.textContent='Не загрузилось файлов: '+failed.length+'. Обновите страницу.';console.error('REG: не загрузились',failed);}
      else status.remove();
      delete window.__regNextScript;delete window.__regFailed;return;
    }
    var batch=list.slice(i,i+4), tags=''; i+=batch.length;
    status.textContent='Загружаем банк заданий… '+i+' / '+list.length;
    batch.forEach(function(src){
      var link=document.createElement('link');link.rel='preload';link.as='script';link.href=src;document.head.appendChild(link);
      var safe=src.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      tags+='<script src="'+safe+'" onerror="window.__regFailed(this.src)"><'+'/script>';
    });
    document.write(tags+'<script>window.__regNextScript();<'+'/script>');
  };
  window.__regNextScript();
})(__REG_SCRIPT_LIST__);
</script>
JS;
        $html=str_replace('</body>',str_replace('__REG_SCRIPT_LIST__',$scriptList,$loader).'</body>',$html);
        echo $html;exit;
    }
    $head=substr($original,0,strpos($original,'</head>'));
    // Strip every script from public entry; only static styles remain.
    $head=preg_replace('~<script\b[^>]*>.*?</script>~is','',$head);
    $gate=substr($original,$gateStart,$gateEnd-$gateStart);
    $gate=str_replace('<form id="passwordGateForm"','<form method="post" action="/" id="passwordGateForm"',$gate);
    $gate=str_replace('id="passwordGateInput"','name="password" id="passwordGateInput"',$gate);
    $gate=str_replace('type="text"','type="password"',$gate);
    $gate=str_replace('type="checkbox" id="passwordGateRemember"','type="checkbox" name="remember" value="1" id="passwordGateRemember"',$gate);
    $gate=str_replace('</form>','<input type="hidden" name="action" value="login"><input type="hidden" name="csrf" value="'.htmlspecialchars($token).'"></form>',$gate);
    $message=$loginError?:(!$hash?'Тестовый пароль ещё не настроен.':'');
    if($message)$gate=str_replace('id="passwordGateError" class="password-gate-error" hidden>Пароль не подошёл. Проверьте ввод и попробуйте ещё раз.','id="passwordGateError" class="password-gate-error">'.htmlspecialchars($message),$gate);
    $show=$loginError!==''||($_GET['access']??'')==='full';
    echo $head.'</head><body class="auth-locked">'.$gate.'<script>const f=document.getElementById("passwordGateForm"),c=document.getElementById("egeChoicePanel"),p=document.getElementById("passwordGateInput");function show(){'.($access?'location.href="/";return;':'').'c.hidden=true;f.hidden=false;p.focus();}document.getElementById("egeFullEntry").onclick=show;document.getElementById("egeBackToChoice").onclick=()=>{f.hidden=true;c.hidden=false;p.value="";};document.getElementById("passwordGateEye").onclick=()=>{p.type=p.type==="password"?"text":"password";p.classList.toggle("password-gate-masked",p.type==="password");};'.($show?'show();':'').'</script></body></html>';exit;
}
// Strict allowlist for anonymous requests. Every other asset requires a session.
$public=['free.html','ege_free_bank.js','ege_free.js','ege_free_scratchpad.js','pdf_export.js','site_theme.js','mathjax-tex-mml-svg.js','html2canvas.min.js','jspdf.umd.min.js','compressed.mp4','logo.png','favicon.ico'];
if(!$access&&!in_array($path,$public,true))stop(403,'Требуется вход в полную версию.');
if($path==='reg-student.js'){
    header('Content-Type: application/javascript; charset=UTF-8');readfile(__DIR__.'/reg-student.js');exit;
}
$types=['js'=>'application/javascript; charset=UTF-8','css'=>'text/css; charset=UTF-8','json'=>'application/json','png'=>'image/png','jpg'=>'image/jpeg','jpeg'=>'image/jpeg','webp'=>'image/webp','svg'=>'image/svg+xml','gif'=>'image/gif','ico'=>'image/x-icon','mp4'=>'video/mp4','mp3'=>'audio/mpeg','woff'=>'font/woff','woff2'=>'font/woff2','ttf'=>'font/ttf'];
$ext=strtolower(pathinfo($path,PATHINFO_EXTENSION));
if($path==='free.html')$type='text/html; charset=UTF-8';else $type=$types[$ext]??null;
if(!$type||str_starts_with($path,'reg-deploy/'))stop(404,'Не найдено');
$file=realpath($source.'/'.$path);if(!$file||!str_starts_with($file,$source.'/')||!is_file($file))stop(404,'Не найдено');
header('Content-Type: '.$type);
// Revalidate cached asset bytes only AFTER the server-side access check above.
// This reduces repeat traffic without permitting a fresh request after logout.
$textAsset=in_array($ext,['js','css','json','svg'],true);
if($path!=='free.html'){
    $etag='W/"'.hash('sha256',$path.'|'.filesize($file).'|'.filemtime($file).'|'.($path==='app_core.js'?filemtime(__FILE__):0)).'"';
    header('Cache-Control: private, no-cache, must-revalidate');
    header('Vary: Cookie, Accept-Encoding');header('ETag: '.$etag);
    if(trim((string)($_SERVER['HTTP_IF_NONE_MATCH']??''))===$etag){http_response_code(304);exit;}
}
if($method==='HEAD')exit;
// Let PHP compress textual banks; do not send an uncompressed content length.
if($textAsset && function_exists('ob_gzhandler') && !filter_var(ini_get('zlib.output_compression'),FILTER_VALIDATE_BOOLEAN)){
    ob_start('ob_gzhandler',65536);
}
if($path==='app_core.js'){
    $js=file_get_contents($file);
    $js=str_replace('async function downloadStudentHTML() {','async function downloadStudentHTML(regPublish = false) {',$js,$n1);
    $needle='html = imageExport.html;';
    // Unique anchor immediately after offline image embedding in student export.
    $needle='const imageExport = await egeEmbedExportImages(html);'."\n        ".$needle;
    $js=str_replace($needle,$needle.' if (regPublish === true) { if(imageExport.externalImages.length) throw new Error("Не все рисунки встроены."); return html; }',$js,$n2);
    if($n1!==1||$n2!==1)stop(503,'Нужно обновить адаптер генератора.');echo $js;exit;
}
if(!$textAsset)header('Content-Length: '.filesize($file));readfile($file);
