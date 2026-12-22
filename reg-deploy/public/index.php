<?php
declare(strict_types=1);
// CLI-only one-time preparation; originals stay intact outside the document root.
function prepareOptimizedBank(): void {
    $home = __DIR__;
    $source = realpath($home . '/generator11prof-reg-test');
    $state = $home . '/prof-test-state';
    $final = $state . '/optimized-v1';
    if (!$source || !is_file($source . '/index.html') || !is_dir($state)) throw new RuntimeException('Source or private state missing');
    if (is_dir($final)) throw new RuntimeException('optimized-v1 already exists; no files replaced');
    $temp = $state . '/optimized-tmp-' . bin2hex(random_bytes(6));
    umask(0077);
    if (!mkdir($temp, 0700) || !mkdir($temp.'/images', 0700)) throw new RuntimeException('Cannot create optimization directory');
    ini_set('memory_limit', '512M');
    ini_set('pcre.backtrack_limit', '100000000');
    $html = file_get_contents($source.'/index.html');
    preg_match_all('~<script defer src="([^"<>]+)"></script>~', $html, $matches);
    $bank=[]; $start=false;
    foreach ($matches[1] as $src) {
        $name = explode('?', $src, 2)[0];
        if ($name==='battle_template.js') $start=true;
        if ($start) $bank[]=$src;
        if ($name==='ege_exam_structure.js') break;
    }
    if(count($bank)<30 || !str_starts_with(end($bank), 'ege_exam_structure.js')) throw new RuntimeException('Unexpected script list');
    $mapFiles=['task8_extra_images.js','task11_images_1.js','task11_images_2.js','task11_extra_images.js','task9.js'];
    $types=['jpeg'=>'jpg','jpg'=>'jpg','png'=>'png','webp'=>'webp','gif'=>'gif'];
    $count=0; $oldSize=0; $newSize=0; $entries=[];
    foreach($bank as $src) {
        $name=explode('?', $src, 2)[0];
        if(!preg_match('~^[a-zA-Z0-9_]+\.js$~D',$name))throw new RuntimeException('Unexpected file name');
        $js=file_get_contents($source.'/'.$name);
        if($js===false||$js==='')throw new RuntimeException('Cannot read '.$name);
        // Bundle retains separate script execution scopes, as in the original HTML.
        if(str_contains($js,'document.currentScript')||str_contains($js,'import.meta'))throw new RuntimeException('Script requires its own URL: '.$name);
        $oldSize+=strlen($js);
        if(in_array($name,$mapFiles,true)) {
            $n=0;
            $js=preg_replace_callback('~data:image/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=]++)~',function($m)use($types,$temp,&$count,&$n){
                $bytes=base64_decode($m[2],true);
                if($bytes===false||$bytes==='')throw new RuntimeException('Invalid encoded image');
                $ext=$types[$m[1]];
                $imageInfo=@getimagesizefromstring($bytes);
                if(!$imageInfo || !in_array($imageInfo['mime'],['image/jpeg','image/png','image/webp','image/gif'],true))throw new RuntimeException('Invalid image bytes');
                $mime=['jpg'=>'image/jpeg','png'=>'image/png','webp'=>'image/webp','gif'=>'image/gif'];
                if($imageInfo['mime']!==$mime[$ext])throw new RuntimeException('Inconsistent image MIME');
                $file=hash('sha256',$bytes).'.'.$ext;
                if(!is_file($temp.'/images/'.$file)&&file_put_contents($temp.'/images/'.$file,$bytes)!==strlen($bytes))throw new RuntimeException('Cannot write drawing');
                $n++;$count++;
                return 'https://test-prof.sistema-math.ru/reg-image/'.$file;
            },$js);
            if($js===null||$n<1)throw new RuntimeException('No drawings extracted: '.$name);
            echo $name.': '.$n." drawings\n";
        }
        $newSize+=strlen($js);
        $entries[]=[$name,$js];
    }
    if($count<100 || count(array_intersect($mapFiles,array_column($entries,0)))!==count($mapFiles))throw new RuntimeException('Incomplete drawing extraction');
    $payload=json_encode($entries,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
    $bundle='(function(entries){for(const [name,code] of entries){const script=document.createElement("script");script.text=code+"\\n//# sourceURL="+name;document.head.appendChild(script);script.remove();}})('.$payload.');';
    if(file_put_contents($temp.'/bank.js',$bundle)!==strlen($bundle))throw new RuntimeException('Cannot save bank');
    // Scale only the portrait, never the mathematical drawings.
    $photo=$source.'/photo.jpg'; $thumb=$temp.'/photo.jpg';
    if(is_file($photo)&&function_exists('exec')) {
        $out=[];$code=1;
        @exec('convert '.escapeshellarg($photo).' -auto-orient -resize '.escapeshellarg('720x720>').' -strip -quality 85 '.escapeshellarg($thumb).' 2>/dev/null',$out,$code);
        if($code!==0||!is_file($thumb))@unlink($thumb);
    }
    if(is_file($photo)&&!is_file($thumb)&&function_exists('imagecreatefromjpeg')) {
        $im=@imagecreatefromjpeg($photo);
        if($im!==false){
            $exif=function_exists('exif_read_data')?@exif_read_data($photo):false;
            $orientation=(int)($exif['Orientation']??1);
            if(in_array($orientation,[2,4,5,7],true))imageflip($im,in_array($orientation,[2,5,7],true)?IMG_FLIP_HORIZONTAL:IMG_FLIP_VERTICAL);
            $angle=[3=>180,5=>-90,6=>-90,7=>90,8=>90][$orientation]??0;
            if($angle){$rotated=imagerotate($im,$angle,0);if($rotated!==false){imagedestroy($im);$im=$rotated;}}
            $w=imagesx($im);$h=imagesy($im);$scale=min(1,720/max($w,$h));
            $small=imagescale($im,max(1,(int)round($w*$scale)),max(1,(int)round($h*$scale)),IMG_BICUBIC_FIXED);
            if($small!==false){imagejpeg($small,$thumb,85);imagedestroy($small);}imagedestroy($im);
        }
    }
    if(is_file($thumb)&&(!@getimagesize($thumb)||filesize($thumb)>=filesize($photo)))@unlink($thumb);
    if(is_file($thumb))echo 'Portrait: '.filesize($photo).' -> '.filesize($thumb)." bytes\n";
    else echo "Portrait unchanged (no working thumbnail converter)\n";
    $manifest=json_encode(['scripts'=>$bank,'drawings'=>$count,'original_bytes'=>$oldSize,'bundle_bytes'=>strlen($bundle)],JSON_THROW_ON_ERROR);
    if(file_put_contents($temp.'/manifest.json',$manifest)!==strlen($manifest)||!rename($temp,$final))throw new RuntimeException('Cannot activate optimized bank');
    echo 'Bank: '.$oldSize.' -> '.strlen($bundle).' bytes ('.$count." drawings externalized)\n";
    echo "OPTIMIZATION READY\n";
}
if(PHP_SAPI==='cli'){
    if(($argv[1]??'')!=='--prepare')exit(2);
    try{prepareOptimizedBank();exit(0);}catch(Throwable $e){fwrite(STDERR,$e->getMessage()."\n");exit(1);}
}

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
$optimized = $state . '/optimized-v1';
$manifest = is_file($optimized.'/manifest.json') ? json_decode((string)file_get_contents($optimized.'/manifest.json'), true) : null;
$useOptimized = is_array($manifest) && is_file($optimized.'/bank.js') && is_array($manifest['scripts']??null);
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
// Student image URLs authorize only the drawings registered for that worksheet.
$works=$state.'/works';
$studentAssets=$works.'/assets';
function regStudentImageName(string $name): bool {return preg_match('~^[a-f0-9]{64}\.(?:jpg|png|webp|gif)$~D',$name)===1;}
function regStudentImageUrls(string $html,string $id,array &$names): string {
    $old='https://test-prof.sistema-math.ru/reg-image/';
    $new='https://test-prof.sistema-math.ru/student-image/'.$id.'/';
    for($level=0;$level<3;$level++){
        $pattern='~'.preg_quote($old,'~').'([a-f0-9]{64}\.(?:jpg|png|webp|gif))(?![a-zA-Z0-9_.-])~';
        $html=preg_replace_callback($pattern,function($m)use(&$names,$new){$names[$m[1]]=true;return $new.$m[1];},$html);
        if($html===null)stop(400,'Не удалось подготовить рисунки варианта.');
        $old=rawurlencode($old);$new=rawurlencode($new);
    }
    return $html;
}
// Some hosting ZIP extractors preserve Unicode names as #Uhhhh escapes.
// Resolve only exact raster names within the original private source tree.
function regResolveSourceRaster(string $source,string $relative): string|false {
    if(strlen($relative)>300||preg_match('~(?:^|/)\.|[\\\\\x00-\x1f]~',$relative)||str_starts_with($relative,'reg-deploy/'))return false;
    if(!preg_match('~\.(?:jpe?g|png|webp|gif)$~iD',$relative))return false;
    $names=[$relative];
    if(function_exists('mb_ord')&&preg_match('~[^\x00-\x7f]~',$relative)){
        foreach(['%04x','%04X'] as $format){
            $encoded=preg_replace_callback('~[^\x00-\x7f]~u',static fn($m)=>'#U'.sprintf($format,mb_ord($m[0],'UTF-8')),$relative);
            if(is_string($encoded))$names[]=$encoded;
        }
    }
    foreach(array_unique($names) as $name){
        $file=realpath($source.'/'.$name);
        if($file!==false&&str_starts_with($file,$source.'/')&&is_file($file))return $file;
    }
    return false;
}
// Register ordinary same-origin raster assets without downloading them to the teacher.
function regStudentSourceImageUrls(string $html,string $id,string $source,array &$names,array &$originals): string {
    $old='https://test-prof.sistema-math.ru/reg-source-image/';
    $new='https://test-prof.sistema-math.ru/student-image/'.$id.'/';
    $resolved=[];
    for($level=0;$level<3;$level++){
        $pattern='~'.preg_quote($old,'~').'([A-Za-z0-9_-]{1,2048})(?![A-Za-z0-9_-])~';
        $html=preg_replace_callback($pattern,function($m)use(&$names,&$originals,&$resolved,$new,$source){
            $token=$m[1];
            if(!isset($resolved[$token])){
                $encoded=base64_decode(strtr($token,'-_','+/'),true);
                if($encoded===false)stop(400,'Некорректный адрес рисунка.');
                $relative=ltrim(rawurldecode($encoded),'/');
                if(strlen($relative)>300||preg_match('~(?:^|/)\.|[\\\\\x00-\x1f]~',$relative)||str_starts_with($relative,'reg-deploy/'))stop(400,'Некорректный адрес рисунка.');
                if(!preg_match('~\.(?:jpe?g|png|webp|gif)$~iD',$relative))stop(400,'Неподдерживаемый рисунок.');
                $file=regResolveSourceRaster($source,$relative);
                if(!$file||!str_starts_with($file,$source.'/')||!is_file($file))stop(409,'Рисунок отсутствует. Обновите генератор и повторите.');
                $info=@getimagesize($file);
                $types=['image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp','image/gif'=>'gif'];
                $ext=$types[$info['mime']??'']??null;
                if(!$ext)stop(409,'Не удалось прочитать рисунок.');
                $digest=hash_file('sha256',$file);
                if($digest===false)stop(503,'Не удалось подготовить рисунок.');
                $name=$digest.'.'.$ext;$names[$name]=true;$originals[$name]=$file;
                $resolved[$token]=$name;
            }
            return $new.$resolved[$token];
        },$html);
        if($html===null)stop(400,'Не удалось подготовить рисунки варианта.');
        $old=rawurlencode($old);$new=rawurlencode($new);
    }
    return $html;
}
// Immutable shared MathJax fragment: versioned so older pupil links keep working.
$studentMathV1=$state.'/student-math-v1.html';
$studentMathMarker='<!--REG_STUDENT_MATH_V1-->';
function regStudentMathV1(string $source): string {
    $core=file_get_contents($source.'/app_core.js');
    if($core===false)stop(503,'Ресурсы формул недоступны.');
    $function=strpos($core,'function egeOfflineMathJaxHTML() {');
    $start=$function===false?false:strpos($core,'return `',$function);
    $end=$start===false?false:strpos($core,'`;',$start+8);
    if($start===false||$end===false)stop(503,'Ресурсы формул недоступны.');
    $fragment=substr($core,$start+8,$end-$start-8);
    if(!str_starts_with($fragment,'<script src="data:text/javascript;base64,')||!str_ends_with($fragment,'</style>')||strlen($fragment)>4*1024*1024||substr_count($fragment,'${window.SCRIPT_END}')!==1)stop(503,'Не удалось подготовить ресурсы формул.');
    return str_replace('${window.SCRIPT_END}','</script>',$fragment);
}
if(preg_match('~^student-image/([a-f0-9]{48})/([a-f0-9]{64}\.(?:jpg|png|webp|gif))$~D',$path,$m)){
    if(!in_array($method,['GET','HEAD'],true))stop(405,'Метод не поддерживается');
    $variant=$works.'/'.$m[1].'.html.gz';
    if(!is_file($variant)||filemtime($variant)<time()-1814400)stop(404,'Ссылка истекла.');
    $list=$works.'/'.$m[1].'.assets.json';
    $allowed=is_file($list)?json_decode((string)file_get_contents($list,false,null,0,500000),true):null;
    if(!is_array($allowed)||!in_array($m[2],$allowed,true))stop(404,'Рисунок не найден.');
    $file=$studentAssets.'/'.$m[2];
    if(!is_file($file))stop(404,'Рисунок не найден.');
    $mime=['jpg'=>'image/jpeg','png'=>'image/png','webp'=>'image/webp','gif'=>'image/gif'];
    header('Content-Type: '.$mime[pathinfo($file,PATHINFO_EXTENSION)]);
    header('Access-Control-Allow-Origin: *');
    header('Content-Length: '.filesize($file));
    header('Cache-Control: private, max-age='.max(0,min(3600,filemtime($variant)+1814400-time())));
    if($method==='GET')readfile($file);exit;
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
if ($path==='publish') {
    if($method!=='POST'||!$access) stop(403,'Требуется вход в полную версию.');
    checkCsrf((string)($_SERVER['HTTP_X_EGE_CSRF']??''));session_write_close();
    if(!is_dir($works)&&!mkdir($works,0700))stop(503,'Хранилище недоступно.');
    // Keep the 21-day store small, but accept normal full 19-task variants.
    $wireMax=32*1024*1024; $rawMax=96*1024*1024;
    if(!function_exists('gzdecode') || !function_exists('gzencode'))stop(503,'На сервере недоступно сжатие вариантов.');
    @ini_set('memory_limit','256M');
    if((int)($_SERVER['CONTENT_LENGTH']??0)>$wireMax)stop(413,'Вариант превышает предел передачи 32 МБ даже в сжатом виде.');
    $wire=file_get_contents('php://input',false,null,0,$wireMax+1);
    if($wire===false||strlen($wire)>$wireMax||$wire==='')stop(413,'Не удалось передать вариант: превышен лимит загрузки сервера.');
    $media=strtolower(trim(explode(';',(string)($_SERVER['CONTENT_TYPE']??''),2)[0]));
    if($media==='application/gzip'){
        $html=@gzdecode($wire,$rawMax+1);
        if($html===false||strlen($html)>$rawMax)stop(413,'Не удалось распаковать вариант: допустимо до 96 МБ HTML.');
    }elseif($media==='text/html'){$html=$wire;}
    else stop(415,'Неподдерживаемый формат варианта.');
    unset($wire);
    if(!str_starts_with($html,'<!DOCTYPE html>'))stop(400,'Некорректный вариант.');
    // Keep references to selected protected drawings, rather than shipping their bytes back to the server.
    $id=bin2hex(random_bytes(24));$selected=[];$sourceImages=[];
    $html=regStudentImageUrls($html,$id,$selected);
    $html=regStudentSourceImageUrls($html,$id,$source,$selected,$sourceImages);
    $sharedMath=str_contains($html,$studentMathMarker);
    if($sharedMath&&substr_count($html,$studentMathMarker)!==1)stop(400,'Некорректная структура варианта.');
    if(count($selected)>4000)stop(413,'Слишком много рисунков в варианте.');
    // Re-encode validated HTML; old standalone HTML links remain supported.
    $packed=gzencode($html,6);unset($html);
    if($packed===false||strlen($packed)>$wireMax)stop(413,'Не удалось сжать вариант до допустимого размера.');
    locked($state.'/works.lock',function()use($works,$studentAssets,$optimized,$source,$studentMathV1,$sharedMath,$sourceImages,$id,$selected,$packed){
        $size=0;$active=[];$keep=[];
        if($sharedMath&&!is_file($studentMathV1))writePrivate($studentMathV1,regStudentMathV1($source));
        if(is_file($studentMathV1))$size+=filesize($studentMathV1);
        foreach(array_merge(glob($works.'/*.html')?:[],glob($works.'/*.html.gz')?:[]) as $f){
            if(filemtime($f)<time()-1814400){@unlink($f);continue;}
            $size+=filesize($f);
            if(preg_match('~^([a-f0-9]{48})\.html(?:\.gz)?$~D',basename($f),$m))$active[$m[1]]=true;
        }
        foreach(glob($works.'/*.runtime-v1')?:[] as $meta){
            if(!preg_match('~^([a-f0-9]{48})\.runtime-v1$~D',basename($meta),$m)||!isset($active[$m[1]])){@unlink($meta);continue;}
            $size+=filesize($meta);
        }
        // References are retained for 21 days, and shared across all pupil links.
        foreach(glob($works.'/*.assets.json')?:[] as $list){
            if(!preg_match('~^([a-f0-9]{48})\.assets\.json$~D',basename($list),$m)||!isset($active[$m[1]])){@unlink($list);continue;}
            $names=json_decode((string)file_get_contents($list),true);
            if(is_array($names))foreach($names as $name)if(is_string($name)&&regStudentImageName($name))$keep[$name]=true;
            $size+=filesize($list);
        }
        if(!is_dir($studentAssets)&&!mkdir($studentAssets,0700))stop(503,'Хранилище рисунков недоступно.');
        foreach(glob($studentAssets.'/*')?:[] as $f){
            $name=basename($f);
            if(!regStudentImageName($name))continue;
            if(!isset($keep[$name])&&!isset($selected[$name])){@unlink($f);continue;}
            $size+=filesize($f);
        }
        $copy=[];
        foreach($selected as $name=>$_){
            if(is_file($studentAssets.'/'.$name))continue;
            $original=$sourceImages[$name]??realpath($optimized.'/images/'.$name);
            if(!$original||!is_file($original)||(!isset($sourceImages[$name])&&!str_starts_with($original,$optimized.'/images/')))stop(409,'Рисунок отсутствует. Обновите генератор и повторите.');
            $copy[$name]=$original;$size+=filesize($original);
        }
        $list=json_encode(array_keys($selected),JSON_THROW_ON_ERROR);
        // Count shared assets once against the storage budget, independent of the number of links.
        if($size+strlen($packed)+strlen($list)>512*1024*1024)stop(507,'Временное хранилище заполнено. Попробуйте позже или скачайте HTML.');
        foreach($copy as $name=>$original){
            $dest=$studentAssets.'/'.$name;
            // A hard link normally snapshots an immutable content-addressed image without copying bytes.
            // If unavailable, copy once per image, not once per worksheet.
            if(isset($sourceImages[$name])||!@link($original,$dest)){
                $tmp=$dest.'.'.bin2hex(random_bytes(8)).'.tmp';
                if(!@copy($original,$tmp)||!@rename($tmp,$dest)){@unlink($tmp);stop(503,'Не удалось сохранить рисунок.');}
                chmod($dest,0600);
            }
        }
        writePrivate($works.'/'.$id.'.assets.json',$list);
        if($sharedMath)writePrivate($works.'/'.$id.'.runtime-v1','1');
        writePrivate($works.'/'.$id.'.html.gz',$packed);
    });sendJson(['url'=>'/student/'.$id]);
}
if(preg_match('~^student/([a-f0-9]{48})$~D',$path,$m)){
    session_write_close();if(!in_array($method,['GET','HEAD'],true))stop(405,'Метод не поддерживается');
    $oldFile=$works.'/'.$m[1].'.html'; $gzipFile=$oldFile.'.gz';
    $packed=is_file($gzipFile); $file=$packed?$gzipFile:$oldFile;
    if(!is_file($file)||filemtime($file)<time()-1814400)stop(404,'Ссылка не найдена или истекла. Попросите учителя отправить новую.');
    // Opaque origin prevents uploaded active HTML accessing teacher sessions or resources.
    header("Content-Security-Policy: sandbox allow-scripts allow-downloads; default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob: https:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
    header('Content-Type: text/html; charset=UTF-8');
    if($packed&&is_file($works.'/'.$m[1].'.runtime-v1')){
        if($method==='HEAD')exit;
        @ini_set('memory_limit','256M');
        $compressed=file_get_contents($file);
        $html=$compressed===false?false:@gzdecode($compressed,96*1024*1024+1);
        unset($compressed);
        $math=is_file($studentMathV1)?file_get_contents($studentMathV1):false;
        if($html===false||$math===false||substr_count($html,$studentMathMarker)!==1)stop(503,'Ресурсы варианта недоступны.');
        if(function_exists('ob_gzhandler')&&!filter_var(ini_get('zlib.output_compression'),FILTER_VALIDATE_BOOLEAN))ob_start('ob_gzhandler',65536);
        echo str_replace($studentMathMarker,$math,$html);exit;
    }
    if($packed){
        // Existing uncompressed links still work. New links store HTML compressed.
        header('Vary: Accept-Encoding');
        $acceptGzip=false;
        foreach(explode(',',strtolower((string)($_SERVER['HTTP_ACCEPT_ENCODING']??''))) as $part){
            $params=explode(';',trim($part));
            if(trim($params[0])!=='gzip')continue;
            $q=1.0;foreach(array_slice($params,1) as $param){if(preg_match('~^q\s*=\s*([0-9.]+)$~D',trim($param),$quality))$q=(float)$quality[1];}
            if($q>0)$acceptGzip=true;
        }
        if($acceptGzip){
            @ini_set('zlib.output_compression','0');
            header('Content-Encoding: gzip');if($method!=='HEAD')readfile($file);
        }elseif($method!=='HEAD'){readgzfile($file);}
    }elseif($method!=='HEAD'){readfile($file);}
    exit;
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
        $html=str_replace('</body>', '<form method="post" action="/"><input type="hidden" name="action" value="logout"><input type="hidden" name="csrf" value="'.htmlspecialchars($token).'"/><button type="submit" style="position:fixed;bottom:8px;right:8px;z-index:1000">Выйти</button></form><script>window.__REG_CSRF='.$json.';</script><script defer src="reg-student-fast3.js"></script></body>',$html);
        // Shared hosting cannot reliably serve every bank file in parallel.
        // Preload small groups while the HTML parser is still active,
        // so their existing DOMContentLoaded listeners run normally.
        $scripts=[];
        $bankAdded=false;
        $bankScripts=$useOptimized?array_fill_keys($manifest['scripts'],true):[];
        $html=preg_replace_callback('~<script defer src="([^"<>]+)"></script>~',function($m)use(&$scripts,&$bankAdded,$bankScripts){
            if(isset($bankScripts[$m[1]])){
                if(!$bankAdded){$scripts[]='reg-bank.js?v=lazy1';$bankAdded=true;}
                return '';
            }
            $script=$m[1];$suffix=str_contains($script,'?')?'&':'?';
            if(preg_match('~^app_core\.js(?:\?.*)?$~D',$script))$script.=$suffix.'reg=fast-student-v2';
            elseif(preg_match('~^presentations\.js(?:\?.*)?$~D',$script))$script.=$suffix.'reg=pres-bg-v3';
            $scripts[]=$script;return '';
        },$html);
        if($useOptimized){
            $inlineHelper=<<<'INLINEJS'
// Resolve only the protected drawings actually referenced by this exported document.
window.regInlineGeneratedImages = (() => {
    const origin = location.origin;
    const prefix = origin + '/reg-image/';
    const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const forms = [prefix, encodeURIComponent(prefix), encodeURIComponent(encodeURIComponent(prefix))];
    const patterns = forms.map(p => new RegExp(escapeRegExp(p) + '([a-f0-9]{64}\\.(?:jpg|png|webp|gif))', 'g'));
    const exact = new Map();
    let active = 0;
    const queue = [];
    function pump() {
        while (active < 3 && queue.length) {
            active++;
            const job = queue.shift();
            job.run().then(job.resolve, job.reject).finally(() => {active--; pump();});
        }
    }
    function getImage(name) {
        if (exact.has(name)) return exact.get(name);
        const promise = new Promise((resolve, reject) => {
            queue.push({resolve, reject, run: async () => {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 35000);
                try {
                    const response = await fetch(prefix + name, {credentials: 'same-origin', cache: 'no-cache', signal: controller.signal});
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    const blob = await response.blob();
                    if (!/^image\//i.test(blob.type)) throw new Error('Ответ не является рисунком');
                    return await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result);
                        reader.onerror = () => reject(new Error('Ошибка чтения рисунка'));
                        reader.readAsDataURL(blob);
                    });
                } finally {clearTimeout(timer);}
            }});
            pump();
        });
        exact.set(name, promise);
        promise.catch(() => exact.delete(name));
        return promise;
    }
    return async function(html) {
        if (typeof html !== 'string') return html;
        const names = new Set();
        for (const pattern of patterns) {for (const match of html.matchAll(pattern)) names.add(match[1]);}
        if (!names.size) return html;
        const images = new Map();
        await Promise.all([...names].map(async name => images.set(name, await getImage(name))));
        for (let i = 0; i < patterns.length; i++) {
            html = html.replace(patterns[i], (_, name) => {
                let data = images.get(name);
                for (let j = 0; j < i; j++) data = encodeURIComponent(data);
                return data;
            });
        }
        return html;
    };
})();

// Embed the presentation's decorative backgrounds exactly once per unique asset.
// Local exported HTML must not depend on the teacher's signed-in session.
window.regInlinePresentationBackgrounds = async function(html) {
    const pattern = /(\bbackground(?:-image)?\s*:\s*)url\(\s*(?:'([^']*)'|"([^"]*)"|([^)]*))\s*\)/gi;
    const assets = new Map();
    const oldBase = 'https://svetlana18011991.github.io/generator11prof/';
    function assetUrl(raw) {
        const value = raw.trim();
        if (!value) return '';
        if (/^(data:|blob:)/i.test(value)) return value;
        const url = new URL(value.startsWith(oldBase) ? value.slice(oldBase.length) : value, location.origin + '/');
        if (url.origin !== location.origin) throw new Error('Внешний фон недоступен для сохранения');
        return url.href;
    }
    function register(raw) {
        const url = assetUrl(raw);
        if (!url) return null;
        if (!assets.has(url)) assets.set(url, {marker: 'reg-pres-bg-' + assets.size + '-end', url});
        return assets.get(url);
    }
    html = html.replace(pattern, (match, prop, single, double, plain) => {
        const asset = register(single ?? double ?? plain ?? '');
        // Keep the inline shorthand's positioning, sizing and repeat values intact.
        // The small inert marker is matched by a direct background-image rule below.
        return asset ? prop + "url('data:," + asset.marker + "')" : match;
    });
    if (!assets.size) return html;
    if (!/<\/head\s*>/i.test(html)) throw new Error('Не найден заголовок презентации');
    const pending = [...assets.values()];
    async function worker() {
        for (;;) {
            const asset = pending.shift();
            if (!asset) break;
            if (/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(asset.url)) {
                asset.data = asset.url;
                continue;
            }
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 35000);
            try {
                const response = await fetch(asset.url, {credentials: 'same-origin', signal: controller.signal});
                if (!response.ok) throw new Error('HTTP ' + response.status);
                const blob = await response.blob();
                if (!/^image\//i.test(blob.type)) throw new Error('Файл фона не является изображением');
                asset.data = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = () => reject(new Error('Ошибка чтения фона'));
                    reader.readAsDataURL(blob);
                });
                // A base64 data URL is safe to place in the generated CSS.
                if (!/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(asset.data)) throw new Error('Некорректный формат фона');
            } finally {clearTimeout(timer);}
        }
    }
    await Promise.all(Array.from({length: Math.min(3, pending.length)}, worker));
    // Large data URLs can exceed browser limits on custom-property substitution.
    // One ordinary CSS rule per asset avoids that limit and avoids per-slide duplication.
    const css = [...assets.values()].map(a => '[style*="' + a.marker + '"]{background-image:url("' + a.data + '") !important;}').join('\n');
    return html.replace(/<\/head\s*>/i, end => '<style id="reg-pres-embedded-backgrounds">\n' + css + '\n</style>' + end);
};
INLINEJS;
            $html=str_replace('</body>','<script>'.$inlineHelper.'</script></body>',$html);
        }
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
// Use a new virtual path: the old static file can be served ahead of PHP by nginx.
if(in_array($path,['reg-student-fast3.js','reg-student.js'],true)){
    header('Content-Type: application/javascript; charset=UTF-8');
    echo <<<'REGSTUDENTJS'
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
      const started=performance.now();
      status('Подготавливаем задания (быстрый режим)…');
      const html=await window.downloadStudentHTML(true);
      const prepared=performance.now();
      if(typeof html!=='string')throw new Error('Сначала сгенерируйте вариант. Если не получилось, скачайте HTML.');
      status('Сжимаем вариант для быстрой загрузки…');
      let body=new Blob([html],{type:'text/html; charset=UTF-8'}), type='text/html; charset=UTF-8';
      if(typeof CompressionStream==='function') {
        try {
          body=await new Response(body.stream().pipeThrough(new CompressionStream('gzip'))).blob();
          type='application/gzip';
        }catch(error){console.warn('Сжатие браузером недоступно',error);}
      }
      if(body.size>32*1024*1024)throw new Error('Вариант слишком большой для передачи (более 32 МБ).');
      const compressed=performance.now();
      status('Создаём ссылку…');
      const response=await fetch('/publish',{method:'POST',headers:{'Content-Type':type,'X-EGE-CSRF':window.__REG_CSRF},body:body,credentials:'same-origin'});
      if(!response.ok){
        const detail=(await response.text()).trim();
        if(response.status===413 && (!detail || detail.startsWith('<')))throw new Error('Сервер ограничил объём загрузки.');
        throw new Error(detail && !detail.startsWith('<')?detail.slice(0,200):'Не удалось создать ссылку: HTTP '+response.status);
      }
      const data=await response.json();if(!/^\/student\/[a-f0-9]{48}$/.test(data.url))throw new Error('Некорректная ссылка.');
      const completed=performance.now();
      const seconds=ms=>(ms/1000).toFixed(1).replace('.',',')+' с';
      field.value=new URL(data.url,location.origin).href;open.href=field.value;open.hidden=false;
      status('Ссылка готова за '+seconds(completed-started)+'. Подготовка: '+seconds(prepared-started)+', сжатие: '+seconds(compressed-prepared)+', сервер: '+seconds(completed-compressed)+'. Действует 21 день.');
      box.scrollIntoView({behavior:'smooth',block:'nearest'});
    } catch(e){status(e.message||'Не удалось создать ссылку.');}finally{busy=false;}
  };
  window.egeCopyStudentLink=async()=>{
    const value=el('ege-link-share-url').value;if(!value){status('Сначала создайте ссылку.');return;}
    try{await navigator.clipboard.writeText(value);status('Ссылка скопирована.');}catch{status('Откройте вариант и скопируйте адрес из браузера.');}
  };
})();
REGSTUDENTJS;
    exit;
}
$types=['js'=>'application/javascript; charset=UTF-8','css'=>'text/css; charset=UTF-8','json'=>'application/json','png'=>'image/png','jpg'=>'image/jpeg','jpeg'=>'image/jpeg','webp'=>'image/webp','svg'=>'image/svg+xml','gif'=>'image/gif','ico'=>'image/x-icon','mp4'=>'video/mp4','mp3'=>'audio/mpeg','woff'=>'font/woff','woff2'=>'font/woff2','ttf'=>'font/ttf'];
$ext=strtolower(pathinfo($path,PATHINFO_EXTENSION));
if($path==='free.html')$type='text/html; charset=UTF-8';else $type=$types[$ext]??null;
if(!$type||str_starts_with($path,'reg-deploy/'))stop(404,'Не найдено');
$resourceRoot=$source;
$filename=$source.'/'.$path;
if($useOptimized && $access){
    if($path==='reg-bank.js'){$resourceRoot=$optimized;$filename=$optimized.'/bank.js';}
    elseif($path==='photo.jpg' && is_file($optimized.'/photo.jpg')){$resourceRoot=$optimized;$filename=$optimized.'/photo.jpg';}
    elseif(preg_match('~^reg-image/([a-f0-9]{64}\.(?:jpg|png|webp|gif))$~D',$path,$imageMatch)){$resourceRoot=$optimized;$filename=$optimized.'/images/'.$imageMatch[1];}
}
$file=realpath($filename);
if($file===false&&$resourceRoot===$source&&$access)$file=regResolveSourceRaster($source,$path);
if(!$file||!str_starts_with($file,$resourceRoot.'/')||!is_file($file))stop(404,'Не найдено');
header('Content-Type: '.$type);
// Revalidate cached asset bytes only AFTER the server-side access check above.
// This reduces repeat traffic without permitting a fresh request after logout.
$textAsset=in_array($ext,['js','css','json','svg'],true);
if($path!=='free.html'){
    $etag='W/"'.hash('sha256',$path.'|'.filesize($file).'|'.filemtime($file).'|'.(in_array($path,['app_core.js','presentations.js','pdf_export.js'],true)?filemtime(__FILE__):0). '|'.($resourceRoot===$optimized?'optimized-v1':'original')).'"';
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
    if($n1!==1||$n2!==1)stop(503,'Нужно обновить адаптер генератора.');
    if($useOptimized){
        // A pupil cannot switch seasons inside a saved worksheet. Keep only the selected background in link mode.
        $studentStart=strpos($js,'async function downloadStudentHTML(regPublish = false) {');
        $studentEnd=$studentStart===false?false:strpos($js,'const imageExport = await egeEmbedExportImages(html);',$studentStart);
        if($studentStart===false||$studentEnd===false)stop(503,'Не удалось подготовить компактный вариант.');
        $studentTemplate=substr($js,$studentStart,$studentEnd-$studentStart);
        $studentTemplate=str_replace('${egeOfflineMathJaxHTML()}','${regPublish === true ? "<!--REG_STUDENT_MATH_V1-->" : egeOfflineMathJaxHTML()}',$studentTemplate,$nMath);
        $studentTemplate=preg_replace_callback('~^[ \t]*\.bg-(winter|spring|summer|autumn)\{background:[^\r\n]*+$~m',function($m){
            return '${regPublish === true && theme !== "'.$m[1].'" ? "" : `'.$m[0].'`}';
        },$studentTemplate,-1,$nThemes);
        if($nMath!==1||$nThemes!==4||$studentTemplate===null)stop(503,'Не удалось подготовить компактное оформление.');
        $js=substr($js,0,$studentStart).$studentTemplate.substr($js,$studentEnd);
        // Alter only the existing export helper, not the bank or other exports.
        $embedStart=strpos($js,'async function egeEmbedExportImages(html) {');
        $embedEnd=$embedStart===false?false:strpos($js,'// Self-contained function:', $embedStart);
        if($embedStart===false||$embedEnd===false)stop(503,'Не удалось подготовить быстрые ученические ссылки.');
        $embed=substr($js,$embedStart,$embedEnd-$embedStart);
        $referenceSetup=<<<'REFERENCESETUP'
async function egeEmbedExportImages(html, regReferenceImages = false) {
        const regRefPrefix = location.origin + '/reg-image/';
        const regPlaceholder = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7#reg-selected-image-';
        function regSwapSelectedImages(value, from, to) {
            for (let level = 0; level < 3; level++) {
                const pattern = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([a-f0-9]{64}\\.(?:jpg|png|webp|gif))(?![a-zA-Z0-9_.-])','g');
                value = value.replace(pattern, (_, name) => to + name);
                from = encodeURIComponent(from); to = encodeURIComponent(to);
            }
            return value;
        }
        // Replace protected URLs with small inert placeholders before parsing; no eager image fetches.
        if (regReferenceImages) html = regSwapSelectedImages(html, regRefPrefix, regPlaceholder);
REFERENCESETUP;
        $embed=str_replace('async function egeEmbedExportImages(html) {',$referenceSetup,$embed,$nEmbed);
        $imageAnchor="if (!source || source.startsWith('#')) return;";
        $imageGuard=<<<'IMAGEGUARD'
                if (regReferenceImages && source.startsWith(regPlaceholder) && /^[a-f0-9]{64}\.(?:jpg|png|webp|gif)$/.test(source.slice(regPlaceholder.length))) {
                    image.setAttribute('crossorigin', 'anonymous');
                    if (image.hasAttribute('data-task3-sources')) {
                        image.removeAttribute('data-task3-sources');
                        image.removeAttribute('data-task3-index');
                        image.removeAttribute('onerror');
                    }
                    return;
                }
                if (regReferenceImages && !image.hasAttribute('data-task3-sources') && /\.(?:jpe?g|png|webp|gif)$/i.test(source)) {
                    const url = new URL(source, sourceBase);
                    if (url.origin === location.origin && !url.search && !url.hash && url.pathname.length <= 900 && !url.pathname.startsWith('/reg-image/')) {
                        const token = btoa(url.pathname).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
                        image.setAttribute(attribute, location.origin + '/reg-source-image/' + token);
                        image.setAttribute('crossorigin', 'anonymous');
                        return;
                    }
                }
IMAGEGUARD;
        $embed=str_replace($imageAnchor,$imageAnchor."\n".$imageGuard,$embed,$nGuard);
        $outerAnchor='saved.documentElement.outerHTML,';
        $embed=str_replace($outerAnchor,'(regReferenceImages ? regSwapSelectedImages(saved.documentElement.outerHTML, regPlaceholder, regRefPrefix) : saved.documentElement.outerHTML),',$embed,$nOuter);
        if($nEmbed!==1||$nGuard!==1||$nOuter!==1)stop(503,'Не удалось подготовить быстрые ученические ссылки.');
        $js=substr($js,0,$embedStart).$embed.substr($js,$embedEnd);
        $replacements=[
            'function generateTowerGame() {' => 'async function generateTowerGame() {',
            'function generateMotivationGame() {' => 'async function generateMotivationGame() {',
            'window.generateBattleGame = function generateBattleGame() {' => 'window.generateBattleGame = async function generateBattleGame() {',
            'function downloadAnswers() {' => 'async function downloadAnswers() {',
            'const imageExport = await egeEmbedExportImages(html);' => 'if (regPublish !== true) html = await window.regInlineGeneratedImages(html); const imageExport = await egeEmbedExportImages(html, regPublish === true);',
            'let blob = new Blob([finalHtml], { type: "text/html;charset=utf-8" });' => 'let blob; try {blob = new Blob([await window.regInlineGeneratedImages(finalHtml)], { type: "text/html;charset=utf-8" });} catch(error){alert("Не удалось загрузить рисунки. Повторите сохранение: "+error.message);return;}',
            'const blob = new Blob([finalHtml], { type: "text/html;charset=utf-8" });' => 'let blob; try {blob = new Blob([await window.regInlineGeneratedImages(finalHtml)], { type: "text/html;charset=utf-8" });} catch(error){alert("Не удалось загрузить рисунки. Повторите сохранение: "+error.message);return;}',
        ];
        foreach($replacements as $from=>$to){$js=str_replace($from,$to,$js,$n);if($n<1)stop(503,'Не удалось подготовить экспорт рисунков.');}
    }
    echo $js;exit;
}
if($useOptimized && $access && $path==='presentations.js'){
    $js=file_get_contents($file);
    $js=str_replace('function generateAndDownloadPresentationHTML(', 'async function generateAndDownloadPresentationHTML(', $js,$n1);
    $js=str_replace('let blob = new Blob([fullHTML], { type: "text/html;charset=utf-8" });','let blob; try {blob = new Blob([await window.regInlinePresentationBackgrounds(await window.regInlineGeneratedImages(fullHTML))], { type: "text/html;charset=utf-8" });} catch(error){alert("Не удалось сохранить рисунки или фон. Повторите сохранение: "+error.message);return;}', $js,$n2);
    if($n1!==1||$n2!==1)stop(503,'Не удалось подготовить экспорт презентации.');echo $js;exit;
}
if($useOptimized && $path==='pdf_export.js'){
    $js=file_get_contents($file);
    $js=str_replace('await libraries();','if(window.regInlineGeneratedImages)html=await window.regInlineGeneratedImages(html); await libraries();',$js,$n);
    if($n!==1)stop(503,'Не удалось подготовить PDF.');echo $js;exit;
}
if(!$textAsset)header('Content-Length: '.filesize($file));readfile($file);
