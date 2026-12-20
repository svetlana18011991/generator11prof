// Self-contained result card, serialized into linked and downloaded student HTML.
// Reused in historical links without modifying their original tasks.
function egeStudentReport(data) {
        const host=document.getElementById('res-box');
        if(!host || host.querySelector('.ege-student-report')) return;
        const seconds=Math.max(0,Math.floor(Number(data.seconds)||0));
        const duration=(seconds>=3600?Math.floor(seconds/3600)+' ч ':'')+Math.floor(seconds/60)%60+' мин '+seconds%60+' с';
        const time=document.createElement('div');
        time.style.cssText='padding:10px 14px;border-radius:8px;background:#e8f1ff;color:#16365c';
        time.textContent='Время выполнения: '+duration;
        (host.firstElementChild||host).appendChild(time);
        const panel=document.createElement('div');
        panel.className='ege-student-report';
        const button=document.createElement('button');
        button.type='button';
        button.style.cssText='display:block;margin:16px auto 0;padding:13px 22px;max-width:100%;border:0;border-radius:10px;background:#17499b;color:white;font:bold 17px Arial;cursor:pointer';
        button.textContent='Скачать карточку итогов';
        panel.appendChild(button);
        const status=document.createElement('div');
        status.setAttribute('role','status');
        status.setAttribute('aria-live','polite');
        status.style.cssText='font-size:14px;margin-top:8px';
        panel.appendChild(status);
        host.appendChild(panel);
        button.addEventListener('click',()=>{try{
            const date=new Date(data.finished).toLocaleString('ru-RU');
            const rows=(data.rows||[]).map((r,i)=>({num:String(r.taskNum||i+1),status:r.status,topic:String(r.topic||'')}));
            const manual=(data.manualTasks||[]).map(String);
            const second=manual.length?'Вторая часть: '+manual.length+' заданий. Оценка по полному решению учителем.':'';
            const allRows=rows.concat(manual.map(num=>({num,status:'manual'}))).sort((a,b)=>Number(a.num)-Number(b.num));
            const diagnosticLines=rows.filter(r=>r.status==='wrong'||r.status==='empty').map(r=>'№ '+r.num+' — '+(r.topic||'Повторить тему задания')+(r.status==='empty'?' (нет ответа)':' (ошибка)'));
            const canvas=document.createElement('canvas');canvas.width=900;
            const cols=7, gridRows=Math.ceil(allRows.length/cols);canvas.height=390+gridRows*66+(diagnosticLines.length?42+diagnosticLines.length*32:0);
            const ctx=canvas.getContext('2d');ctx.fillStyle='#f4f7fb';ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.fillStyle='#16365c';ctx.font='bold 25px Arial';ctx.fillText('Шкатулка математических интерактивов',36,38,828);ctx.font='bold 34px Arial';ctx.fillText('Результат работы',36,94);ctx.font='24px Arial';ctx.fillText(data.title,36,132,828);ctx.font='20px Arial';ctx.fillText(date+'  ·  Время выполнения: '+duration,36,166,828);
            ctx.fillStyle='#187343';ctx.font='bold 48px Arial';ctx.fillText(rows.length?data.correct+' / '+rows.length:'Вторая часть',36,225,828);ctx.fillStyle='#16365c';ctx.font='21px Arial';ctx.fillText('Неверно: '+data.wrong+'     Не решено: '+data.empty,36,261,828);ctx.font='18px Arial';if(second)ctx.fillText(second,36,292,828);
            ctx.fillText('Номера заданий в варианте',36,322);ctx.fillText('+ верно     − неверно     · не решено     Р ручная проверка',36,350,828);
            const colors={correct:'#d6efdf',wrong:'#f9dada',empty:'#e3e7ec',manual:'#dbeafe'};const marks={correct:'+',wrong:'−',empty:'·',manual:'Р'};
            allRows.forEach((row,i)=>{const x=36+i%cols*119,y=366+Math.floor(i/cols)*66;ctx.fillStyle=colors[row.status]||'#e3e7ec';ctx.fillRect(x,y,110,54);ctx.fillStyle='#16365c';ctx.font='bold 22px Arial';ctx.fillText('№ '+row.num+'  '+(marks[row.status]||'?'),x+8,y+33,94);});
            if(diagnosticLines.length){const y=390+gridRows*66;ctx.font='bold 23px Arial';ctx.fillText('Рекомендуем повторить',36,y,828);ctx.font='20px Arial';diagnosticLines.forEach((line,i)=>ctx.fillText(line,36,y+32*(i+1),828));}
            const a=document.createElement('a');a.download='Карточка_итогов.png';a.href=canvas.toDataURL('image/png');document.body.appendChild(a);a.click();a.remove();status.textContent='Карточка итогов подготовлена.';
        }catch(e){status.textContent='Не удалось скачать карточку. Попробуйте ещё раз.';}});
}
