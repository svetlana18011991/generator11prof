"""Verify the copy's real published files without deploying GitHub Pages."""
import json,re,threading,sys,hashlib
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

old,new,previous = map(Path,sys.argv[1:4])
manifest=json.loads((new/'ege-release.json').read_text())
prior=json.loads(previous.read_text())
assert prior['active'] in manifest['versions']
for key,entry in manifest['versions'].items():
    assert (new/'ege-archive'/key/'index.html').is_file(),key
    page=(new/'ege-archive'/key/'index.html').read_text()
    m=re.search(r'window\.__EGE_ARCHIVE_FILES=(\{.*?\});if\(',page)
    assert m,key
    files=json.loads(m[1])
    assert 'app_core.js' in files and 'link_trial.js' in files and 'task19.js' in files
    assert all((new/f).is_file() for f in files.values())
print('Preserved versions:',len(manifest['versions']),flush=True)
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(server.root),**kwargs)
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
server.root=old
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)+'/'
source=(new/'index.html').read_text()
session=re.search(r"var SESSION_STORAGE_KEY = '([^']+)';",source)[1]
password=re.search(r'var PASSWORD_HASH = (\d+);',source)[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    ctx=browser.new_context(accept_downloads=True,viewport={'width':1440,'height':1000})
    ctx.add_init_script('sessionStorage.setItem('+json.dumps(session)+','+json.dumps(password)+')')
    # Browser test uses a real MathJax bundle locally, no dependence on external providers.
    def route(r):
        u=r.request.url
        if u.startswith(url):return r.continue_()
        if 'tex-mml-chtml.js' in u or 'tex-mml-svg.js' in u:
            return r.fulfill(path=new/'mathjax-tex-mml-svg.js',content_type='application/javascript')
        return r.abort()
    ctx.route('**/*',route)
    teacher=ctx.new_page()
    dialogs=[]
    teacher.on('dialog',lambda d:(dialogs.append(d.message),d.dismiss()))
    teacher.set_default_timeout(120000)
    def load():
        teacher.goto(url,wait_until='domcontentloaded')
        teacher.wait_for_selector('#dynamic-tasks .task-row',state='attached')
        teacher.evaluate("document.getElementById('sticker-select').value='none'")
    def snapshot():
        return teacher.evaluate("window.currentGeneratedTasks.map(t=>[t.taskTid,t.taskKind,t.protoIndex,t.sourceTaskIndex,t.text,t.answer])")
    def make_link():
        teacher.evaluate('egeShowStudentLink()')
        link=teacher.locator('#ege-link-share-url').input_value()
        assert link.startswith(url+'v.html#student=3.'),link[:120]
        return link
    def verify_pupil(pupil,expected):
        pupil.set_default_timeout(120000)
        pupil.wait_for_function("(n)=>document.querySelectorAll('.generated-task-block').length===n && !document.documentElement.classList.contains('ege-student-link')",arg=len(expected))
        actual=pupil.locator('.generated-task-block .task-copy').all_text_contents()
        assert len(actual)==len(expected),actual
        # Comparison using normalised rendered text captured on teacher's preview.
        assert [re.sub(r'\s+',' ',x).strip() for x in actual]==expected
        # Complete the actual student work; only the PNG action may appear.
        pupil.evaluate("""()=>{const inputs=[...document.querySelectorAll('.ans-box')];if(inputs[0])inputs[0].value=inputs[0].getAttribute('data-ans');if(inputs[1])inputs[1].value='987654321';}""")
        pupil.locator('#btn-check').click()
        card=pupil.locator('#res-box .ege-student-report button')
        assert card.count()==1
        assert card.text_content().strip()=='Скачать карточку итогов'
        assert 'Время выполнения:' in pupil.locator('#res-box').text_content()
        assert 'navigator.share' not in pupil.evaluate('egeStudentReport.toString()')
        assert 'clipboard' not in pupil.evaluate('egeStudentReport.toString()')
        with pupil.expect_download(timeout=30000) as downloaded:
            card.click()
        png=downloaded.value
        assert png.suggested_filename=='Карточка_итогов.png',png.suggested_filename
        assert Path(png.path()).read_bytes()[:8]==b'\x89PNG\r\n\x1a\n'
        pupil.close()
    def open_link(link,expected):
        pupil=ctx.new_page()
        pupil.goto(link,wait_until='domcontentloaded')
        verify_pupil(pupil,expected)
    def preview_text(): return [re.sub(r'\s+',' ',x).strip() for x in teacher.locator('#output-section .generated-task-block .task-copy').all_text_contents()]
    load()
    teacher.evaluate("document.getElementById('ege-variant-count').value='1'; safeGenerateVariant(null,'full')")
    teacher.wait_for_function("window.egeVariantBatch.length===1 && window.currentGeneratedTasks.length===19 && !document.querySelector('.ege-fast-btn').disabled")
    old_text=preview_text()
    old_link=make_link()
    print('Old full link issued from previous published revision',flush=True)
    server.root=new
    open_link(old_link,old_text)
    print('Old link still restores 19 correct tasks and downloads only the results PNG',flush=True)
    load()
    assert teacher.locator('#ege-selection-count').input_value()=='1'
    assert 'После проверки работы ученик сможет поделиться' not in teacher.locator('body').text_content()
    assert 'navigator.share' not in teacher.evaluate('egeStudentReport.toString()')
    assert teacher.locator('#generation-controls .btn-generate').count()==1
    assert teacher.locator('#generation-controls .btn-generate').text_content().strip()=='Создать варианты по выборке'
    teacher.evaluate("""()=>{
      document.querySelectorAll('input[id^="count-"]').forEach(x=>x.value='0');
      const available=[];
      for(const tid of getUniqueTaskIds()) for(const kind of ['main','extra']){
        const data=getPrototypeData(tid,kind), input=document.getElementById('count-'+(kind==='extra'?'extra-':'')+tid);
        if(!input||!data?.prototypes?.length)continue;
        const boxes=data.prototypes.map((p,i)=>({p,i,el:document.getElementById(getPrototypeCheckboxId(tid,i,kind))})).filter(x=>x.el&&x.p.tasks?.length);
        if(boxes.length>=2)available.push({tid,kind,data,input,boxes});
      }
      const main=available.find(x=>x.kind==='main'&&Number(x.data.part||1)===1);
      const extra=available.find(x=>x.kind==='extra'&&x.tid!==main?.tid);
      const second=available.find(x=>x.kind==='main'&&Number(x.data.part||1)>=2&&x.tid!==extra?.tid);
      if(!main||!extra||!second)throw Error('Missing fixture blocks');
      for(const block of [main,extra,second]){
        block.boxes.forEach((box,i)=>box.el.checked=i<2);
        block.input.value='1';
      }
      updateTaskTotal();
    }""")
    teacher.locator('#ege-selection-count').fill('3')
    teacher.locator('#generation-controls .btn-generate').click()
    teacher.wait_for_function("window.egeVariantBatch.length===3 && !document.querySelector('#generation-controls .btn-generate').disabled")
    plans=teacher.evaluate("window.egeVariantBatch.map(e=>e.plan.map(p=>[p.tid,p.kind,p.protoIndex,p.taskIndex]))")
    assert len(set(map(str,plans)))==3,plans
    assert all(len(p)==3 and sum(x[1]=='extra' for x in p)==1 for p in plans),plans
    for i in range(3):
        teacher.locator('#ege-active-variant').select_option(str(i))
        assert teacher.evaluate("window.manualVariantPlan.map(p=>[p.tid,p.kind,p.protoIndex,p.taskIndex])")==plans[i]
        link=make_link()
        anchor=teacher.locator('#ege-link-open')
        assert anchor.is_visible()
        assert anchor.get_attribute('href')==link
        assert anchor.get_attribute('target')=='_blank'
        if i==0:
            with teacher.expect_popup(timeout=30000) as popup:
                anchor.click()
            verify_pupil(popup.value,preview_text())
            print('New tab opens exact selected student link and downloads PNG',flush=True)
        else:
            open_link(link,preview_text())
    print('Three distinct selections (main, extra, part two) switch and issue correct pupil links',flush=True)
    teacher.evaluate("""()=>{const real=window.egeDownloadReadyPrintPdf;window.egeDownloadReadyPrintPdf=(html,name)=>{
        const d=new DOMParser().parseFromString(html,'text/html');
        window.__testPdf={name,groups:[...d.querySelectorAll('main.print-page')].map(p=>p.querySelectorAll('.task-print-block').length)};
        return real(html,name);
    }}""")
    for mode in ('compact','fields','keys'):
        with teacher.expect_download(timeout=180000) as download:
            if mode=='keys':teacher.evaluate('()=>{downloadAnswers()}')
            else:
                teacher.locator('#btn-group .btn-pdf').click()
                choices=teacher.locator('#ege-print-dialog [data-ege-print]')
                assert choices.evaluate_all("(els)=>els.map(el=>el.dataset.egePrint)")==['compact','fields']
                assert choices.nth(0).evaluate('(el)=>el.getBoundingClientRect().top') < choices.nth(1).evaluate('(el)=>el.getBoundingClientRect().top')
                teacher.locator(f'#ege-print-dialog [data-ege-print="{mode}"]').click()
        result=download.value
        assert result.suggested_filename.endswith('.pdf'),result.suggested_filename
        pdf=PdfReader(result.path())
        assert len(pdf.pages)>=3,len(pdf.pages)
        assert teacher.evaluate('window.__testPdf.groups')==[3,3,3]
        print(mode,'PDF pages:',len(pdf.pages),flush=True)
    teacher.locator('#ege-variant-count').fill('4')
    teacher.locator('.ege-fast-btn').click()
    teacher.wait_for_function("window.egeVariantBatch.length===4 && !document.querySelector('.ege-fast-btn').disabled")
    assert teacher.evaluate('window.egeVariantBatch.every(v=>v.tasks.length===19 && v.tasks.filter(t=>t.part===2).length===7)')
    open_link(make_link(),preview_text())
    print('Four full variants retain 19 tasks and seven part-two tasks',flush=True)

    # Force the exact type of long trigonometric answer shown in the reported bug
    # into all four printed columns; no bank data is modified in the repository.
    teacher.evaluate(r"""()=>{
        const answer='<b>а)</b> \\(x=\\pi n;\\;x=\\frac{\\pi}{4}+2\\pi n;\\;x=-\\frac{3\\pi}{4}+2\\pi n,\\;n\\in\\mathbb Z.\\)<br><b>б)</b> \\(-\\frac{13\\pi}{4},\\;-3\\pi,\\;-2\\pi.\\)';
        for(const entry of window.egeVariantBatch) entry.tasks.find(t=>t.taskTid==='task13').answer=answer;
        window.currentGeneratedTasks.find(t=>t.taskTid==='task13').answer=answer;
        window.__keyChecks=[];
        const actual=window.html2canvas;
        window.html2canvas=(page,options)=>{
            for(const table of page.querySelectorAll('table.ege-answer-table')){
                const rows=[...table.tBodies[0].rows];
                const heads=[...table.tHead.rows[0].cells];
                if(heads[0].getBoundingClientRect().width>=table.getBoundingClientRect().width*.12) throw Error('Number column too wide');
                for(const cell of table.querySelectorAll('td')){
                    const b=cell.getBoundingClientRect();
                    for(const math of cell.querySelectorAll('img.ege-pdf-math')){
                        const m=math.getBoundingClientRect();
                        if(m.left<b.left-1 || m.right>b.right+1 || m.top<b.top-1 || m.bottom>b.bottom+1) throw Error('Math outside cell '+cell.parentElement.rowIndex+': '+JSON.stringify([m.x,m.right,b.x,b.right]));
                    }
                    if(cell.scrollWidth>cell.clientWidth+2) throw Error('Answer cell overflow');
                }
                const area=page.querySelector('.ege-keys-content')||page;
                const end=area.querySelector('.ege-keys-note')||table;
                if(end.getBoundingClientRect().bottom>area.getBoundingClientRect().bottom-parseFloat(getComputedStyle(area).paddingBottom)+1) throw Error('Answer table outside printable page');
                window.__keyChecks.push({rows:rows.map(r=>Number(r.cells[0].textContent)),columns:heads.length-1,math:table.querySelectorAll('img.ege-pdf-math').length});
            }
            return actual(page,options);
        };
    }""")
    for mode in ('compact','fields','keys'):
        with teacher.expect_download(timeout=180000) as download:
            if mode=='keys':teacher.evaluate('()=>{downloadAnswers()}')
            else:
                teacher.locator('#btn-group .btn-pdf').click()
                choices=teacher.locator('#ege-print-dialog [data-ege-print]')
                assert choices.evaluate_all("(els)=>els.map(el=>el.dataset.egePrint)")==['compact','fields']
                assert choices.nth(0).evaluate('(el)=>el.getBoundingClientRect().top') < choices.nth(1).evaluate('(el)=>el.getBoundingClientRect().top')
                teacher.locator(f'#ege-print-dialog [data-ege-print="{mode}"]').click()
        result=download.value
        assert result.suggested_filename.endswith('.pdf'),result.suggested_filename
        pdf=PdfReader(result.path())
        assert len(pdf.pages)>=1
        assert all(float(page.mediabox.width)>float(page.mediabox.height) for page in pdf.pages)
        checked=teacher.evaluate("window.__keyChecks.splice(0)")
        assert checked and all(p['columns']==4 for p in checked),checked
        assert [row for p in checked for row in p['rows']]==list(range(1,20)),checked
        assert sum(p['math'] for p in checked)>=12,checked
        print('PASS: all 19 rows, four answer columns and long formulas stay within cells:', mode, flush=True)
        print('Full batch',mode,'PDF pages:',len(pdf.pages),flush=True)
    assert not dialogs,dialogs
    browser.close()
server.shutdown()
