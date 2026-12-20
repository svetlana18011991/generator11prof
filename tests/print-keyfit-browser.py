"""Regression: original generator's downloaded HTML / native PDF answer keys."""
import json,re,threading,sys
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

root=Path.cwd()
assets=Path(sys.argv[1])/'es5'
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(root),**kwargs)
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)+'/'
source=(root/'index.html').read_text()
session=re.search(r"var SESSION_STORAGE_KEY = '([^']+)';",source)[1]
password=re.search(r'var PASSWORD_HASH = (\d+);',source)[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True,viewport={'width':1440,'height':1000})
    ctx.add_init_script('sessionStorage.setItem('+json.dumps(session)+','+json.dumps(password)+');window.print=()=>{window.__testPrintReady=true;}')
    def route(r):
        u=r.request.url
        if u.startswith(url):return r.continue_()
        path=urlparse(u).path
        if '/es5/' in path:
            p=assets/path.split('/es5/',1)[1]
            if p.is_file():return r.fulfill(path=p,headers={'Access-Control-Allow-Origin':'*'})
        return r.abort()
    ctx.route('**/*',route)
    teacher=ctx.new_page()
    teacher.set_default_timeout(120000)
    dialogs=[]
    teacher.on('dialog',lambda d:(dialogs.append(d.message),d.dismiss()))
    teacher.goto(url,wait_until='domcontentloaded')
    teacher.wait_for_selector('#dynamic-tasks .task-row',state='attached')
    teacher.evaluate("document.getElementById('sticker-select').value='none';document.getElementById('ege-variant-count').value='4';safeGenerateVariant(null,'full')")
    teacher.wait_for_function("window.egeVariantBatch.length===4 && window.currentGeneratedTasks.length===19 && !document.querySelector('.ege-fast-btn').disabled")
    teacher.evaluate(r"""()=>{
        const answer='<b>а)</b> \\(x=\\pi n;\\;x=\\frac{\\pi}{4}+2\\pi n;\\;x=-\\frac{3\\pi}{4}+2\\pi n,\\;n\\in\\mathbb Z.\\)<br><b>б)</b> \\(-\\frac{13\\pi}{4},\\;-3\\pi,\\;-2\\pi.\\)';
        for(const entry of window.egeVariantBatch) entry.tasks.find(t=>t.taskTid==='task13').answer=answer;
        window.currentGeneratedTasks.find(t=>t.taskTid==='task13').answer=answer;
    }""")
    for mode in ('compact','fields','keys'):
        with teacher.expect_download(timeout=120000) as download:
            if mode=='keys':teacher.evaluate('downloadAnswers()')
            else:teacher.evaluate('(m)=>downloadPrintPDF(m)',mode)
        html=download.value
        fixture=root/('.keyfit-test-'+mode+'.html')
        fixture.write_bytes(Path(html.path()).read_bytes())
        page=ctx.new_page()
        page.set_default_timeout(120000)
        page.emulate_media(media='print')
        page.goto(url+fixture.name,wait_until='load')
        if mode=='keys':
            page.wait_for_function("Boolean(window.__egeKeyLayoutReady)")
            page.evaluate("window.__egeKeyLayoutReady")
        else:page.wait_for_function("window.__testPrintReady===true")
        checked=page.evaluate("""()=>{
            const checks=[];
            for(const table of document.querySelectorAll('table.ege-answer-table')){
                const rows=[...table.tBodies[0].rows];
                const heads=[...table.tHead.rows[0].cells];
                if(heads[0].getBoundingClientRect().width>=table.getBoundingClientRect().width*.12) throw Error('Number column too wide');
                for(const cell of table.querySelectorAll('td')){
                    const b=cell.getBoundingClientRect();
                    for(const math of cell.querySelectorAll('mjx-container')){
                        const m=math.getBoundingClientRect();
                        if(m.left<b.left-1 || m.right>b.right+1 || m.top<b.top-1 || m.bottom>b.bottom+1) throw Error('Math outside cell '+cell.parentElement.rowIndex+': '+JSON.stringify([m.x,m.right,b.x,b.right]));
                    }
                    if(cell.scrollWidth>cell.clientWidth+2) throw Error('Answer cell overflow');
                }
                const area=table.closest('.ege-keys-content,.ege-key-sheet');
                const end=area.querySelector('.ege-keys-note')||table;
                if(end.getBoundingClientRect().bottom>area.getBoundingClientRect().bottom-parseFloat(getComputedStyle(area).paddingBottom)+1) throw Error('Answer table outside printable page');
                checks.push({rows:rows.map(r=>Number(r.cells[0].textContent)),columns:heads.length-1,math:table.querySelectorAll('mjx-container').length,chtml:table.querySelectorAll('mjx-container[jax="CHTML"]').length});
            }
            return checks;
        }""")
        assert checked and all(p['columns']==4 for p in checked),checked
        assert [row for p in checked for row in p['rows']]==list(range(1,20)),checked
        assert sum(p['chtml'] for p in checked)>=12,checked
        from io import BytesIO
        pdf=PdfReader(BytesIO(page.pdf(prefer_css_page_size=True,print_background=True)))
        assert len(pdf.pages)>=1
        if mode=='keys':assert len(pdf.pages)==len(checked),(len(pdf.pages),len(checked))
        assert all(p.extract_text().strip() for p in pdf.pages), 'Blank printed page'
        assert all(float(p.mediabox.width)>float(p.mediabox.height) for p in pdf.pages)
        print('PASS original CHTML native PDF',mode,'all 19 rows and 4 columns; pages:',len(pdf.pages),flush=True)
        page.close()
        fixture.unlink()
    assert not dialogs,dialogs
    browser.close()
server.shutdown()
