// Compare the actual published teacher and student banks against their original bytes.
// Runs in Pages CI, before uploading any artifact.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const out=process.argv[2];
assert(out,'Pass the generated Pages directory');
const read=(dir,name)=>fs.readFileSync(path.join(dir,name),'utf8');
const src=read(root,'index.html');
const manifest=JSON.parse(read(out,'ege-release.json'));
const archive=read(out,'ege-archive/'+manifest.active+'/index.html');
const mapping=JSON.parse(archive.match(/window\.__EGE_ARCHIVE_FILES=(\{[^\n]*?\});if\(/)[1]);
const names=[...src.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)]
    .map(m=>m[1].split('?')[0])
    .filter(n=>/^(?:task\d+|archive_task\d+|ege_exam_structure).*\.js$/.test(n));
assert(names.length>=30);
function bank(folder, map={}){
    const base='https://prof.sistema-math.ru/';
    const context=vm.createContext({console,URL,location:{href:base},document:{baseURI:base},database:{}});
    context.window=context;
    for(const n of names) vm.runInContext(read(folder,map[n]||n),context,{filename:n,timeout:15000});
    return {database:context.database,extraDatabase:context.extraDatabase};
}
const original=bank(root), teacher=bank(out), pupil=bank(out,mapping);
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const raster=/data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/]+={0,2})/gi;
const graph=/ege-objects\/graph-([a-f0-9]{64})\.(png|jpeg|webp|gif)/g;
const seen=new Set();
function normalize(value){
    return JSON.stringify(value).replace(raster,(all,fmt,payload)=>{
        let ext=fmt.toLowerCase();if(ext==='jpg')ext='jpeg';
        return 'ege-objects/graph-'+digest(Buffer.from(payload,'base64'))+'.'+ext;
    });
}
for(const key of ['database','extraDatabase']){
    const bankNames=Object.keys(original[key]).filter(n=>/^(?:task\d+|archive_task\d+)$/.test(n));
    assert.deepEqual(Object.keys(teacher[key]),Object.keys(original[key]));
    assert.deepEqual(Object.keys(pupil[key]),Object.keys(original[key]));
    for(const n of bankNames){
        const srcEntry=normalize(original[key][n]);
        const teachEntry=normalize(teacher[key][n]);
        const studentEntry=normalize(pupil[key][n]);
        assert.equal(digest(teachEntry),digest(srcEntry),key+' '+n+' changed in teacher bank');
        assert.equal(digest(studentEntry),digest(srcEntry),key+' '+n+' changed in pupil bank');
        // Links use exact strings including graph src; check those strings are
        // identical in teacher and matching pupil archive, without normalization.
        assert.equal(digest(JSON.stringify(teacher[key][n])),digest(JSON.stringify(pupil[key][n])),key+' '+n+' mismatch between teacher and pupil');
        for(const m of JSON.stringify(teacher[key][n]).matchAll(graph)){
            if(seen.has(m[0])) continue;
            const bytes=fs.readFileSync(path.join(out,m[0]));
            assert.equal(digest(bytes),m[1],'Incorrect image bytes '+m[0]);
            seen.add(m[0]);
        }
    }
}
assert(seen.size>100,'Expected more than one hundred separately loaded graphs');
let before=0,after=0;
for(const n of names){
    before+=fs.statSync(path.join(root,n)).size;
    after+=fs.statSync(path.join(out,n)).size;
}
assert(after<before*.5,'Graph bank should be less than half its original size');
for(const n of ['app_core.js','presentations.js','pdf_export.js']){
    execFileSync(process.execPath,['--check',path.join(out,n)]);
    assert(read(out,n).includes('egeEmbedSplitGraphImages'),n+' export integration missing');
}
console.log('PASS: identical problem/answer/graph data in teacher and pupil banks, '+seen.size+' byte-verified images; startup bank '+before+' -> '+after+' bytes.');

(async()=>{
    // Test both visible task HTML and URL-encoded presentation explanations.
    const first=[...seen][0], image=fs.readFileSync(path.join(out,first));
    const format=first.split('.').pop();
    let calls=0;
    class Reader{
        async readAsDataURL(blob){this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload();}
    }
    const w={__EGE_RELEASE:{root:'https://prof.sistema-math.ru/'}};
    vm.runInNewContext(read(root,'ege_versions/split_graphs.js'),{window:w,URL,AbortController,setTimeout,clearTimeout,FileReader:Reader,fetch:async()=>{calls++;return {ok:true,blob:async()=>new Blob([image],{type:'image/'+format})};}});
    const content='<img src="'+first+'">'+encodeURIComponent('<img src="'+first+'">');
    const converted=await w.egeEmbedSplitGraphImages(content);
    assert(!converted.includes('graph-'));
    const data='data:image/'+format+';base64,'+image.toString('base64');
    assert(converted.includes(data));
    assert(converted.includes(encodeURIComponent(data)));
    assert.equal(calls,1);
    console.log('PASS: offline export embeds the graph once for normal and encoded HTML.');
})().catch(err=>{console.error(err);process.exitCode=1;});
