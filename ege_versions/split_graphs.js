// Load only graphs included in the exported document; keep offline files portable.
(function(){
    const root = window.__EGE_RELEASE.root;
    const cache = new Map();
    const rawPattern = /ege-objects\/graph-[a-f0-9]{64}\.(?:png|jpeg|webp|gif)/g;
    const encodedPattern = /ege-objects%2Fgraph-[a-f0-9]{64}\.(?:png|jpeg|webp|gif)/gi;
    const queue = [];
    let running = 0;
    function drain(){
        while(running < 4 && queue.length){
            const item = queue.shift();
            running++;
            Promise.resolve().then(item.work).then(item.resolve,item.reject).finally(()=>{running--;drain();});
        }
    }
    function limited(work){
        return new Promise((resolve,reject)=>{queue.push({work,resolve,reject});drain();});
    }
    async function readGraph(path){
        let last;
        const url = new URL(path,root).href;
        for(let attempt=0;attempt<2;attempt++){
            const controller = new AbortController();
            const timer = setTimeout(()=>controller.abort(),30000);
            try{
                const response = await fetch(url,{cache:'force-cache',signal:controller.signal});
                if(!response.ok) throw Error('HTTP '+response.status);
                const blob = await response.blob();
                if(!/^image\//i.test(blob.type)) throw Error('Файл рисунка недоступен');
                return await new Promise((resolve,reject)=>{
                    const reader = new FileReader();
                    reader.onload = ()=>resolve(reader.result);
                    reader.onerror = ()=>reject(reader.error || Error('Ошибка чтения рисунка'));
                    reader.readAsDataURL(blob);
                });
            }catch(error){last=error;}
            finally{clearTimeout(timer);}
        }
        throw Error('Не удалось получить рисунок: '+(last?.message||last));
    }
    function get(path){
        if(!cache.has(path)){
            cache.set(path,limited(()=>readGraph(path)).catch(error=>{cache.delete(path);throw error;}));
        }
        return cache.get(path);
    }
    window.egeEmbedSplitGraphImages = async function(html){
        const paths = new Set([
            ...(html.match(rawPattern)||[]),
            ...(html.match(encodedPattern)||[]).map(decodeURIComponent)
        ]);
        if(!paths.size) return html;
        const entries = await Promise.all([...paths].map(async path=>[path,await get(path)]));
        for(const [path,data] of entries){
            const absolute = new URL(path,root).href;
            // Presentation explanations store URI-encoded HTML. Games use raw
            // HTML inside JSON. Preserve both formats and absolute references.
            for(const prefix of [absolute,'./'+path,path]){
                html = html.split(encodeURIComponent(prefix)).join(encodeURIComponent(data));
                html = html.split(prefix).join(data);
            }
        }
        return html;
    };
})();
