/* Полные варианты ЕГЭ 1–19: пачка, очереди прототипов, переключение, компактная печать.
   Остальная логика генератора и ручные подборки остаются в index.html. */
(function () {
    'use strict';

    const examStructure = window.egeExamStructure || {
        taskCount: 19,
        firstPartLast: 12,
        secondPartFirst: 13,
        activeTaskIds: Array.from({length:19}, (_, i) => 'task' + (i + 1))
    };
    const activeTaskIds = examStructure.activeTaskIds;

    window.egeVariantBatch = [];
    window.egeActiveVariantIndex = 0;
    window.egeGenerationMode = 'manual';
    let batchInProgress = false;
    let generationTimer = null;
    let cancelGeneration = null;

    window.egeResetVariants = function () {
        if (cancelGeneration) cancelGeneration();
        window.egeVariantBatch = [];
        window.egeActiveVariantIndex = 0;
        window.egeGenerationMode = 'manual';
        showBatchSwitcher();
    };

    function shuffledIndexes(length) {
        const result = Array.from({length}, (_, i) => i);
        for (let i = result.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [result[i], result[j]] = [result[j], result[i]];
        }
        return result;
    }

    window.egeNormalizeVariantCount = function () {
        const input = document.getElementById('ege-variant-count');
        const raw = input ? Number(input.value) : 1;
        const count = Number.isFinite(raw) && raw > 0 ? Math.max(1, Math.min(40, Math.round(raw))) : 1;
        if (input) input.value = String(count);
        return count;
    };

    function createPrototypeDecks() {
        return {prototypes: new Map(), tasks: new Map(), lastPrototype: new Map(), lastTask: new Map()};
    }

    function nextDeckEntry(key, available, queues, previous) {
        let deck = queues.get(key);
        if (!deck || !deck.length) {
            deck = shuffledIndexes(available.length).map(i => available[i]);
            // Новый цикл не должен сразу повторять последний элемент предыдущего.
            if (deck.length > 1 && deck[deck.length - 1] === previous) {
                const swap = deck.findIndex(v => v !== previous);
                if (swap >= 0) [deck[swap], deck[deck.length - 1]] = [deck[deck.length - 1], deck[swap]];
            }
            queues.set(key, deck);
        }
        return deck.pop();
    }

    function nextFullPick(tid, decks) {
        const data = window.database && window.database[tid];
        if (!data || !Array.isArray(data.prototypes)) return null;
        const eligible = data.prototypes
            .map((p, index) => ({p, index}))
            .filter(x => x.p && Array.isArray(x.p.tasks) && x.p.tasks.length > 0);
        if (!eligible.length) return null;
        const available = eligible.map(x => x.index);
        const protoIndex = nextDeckEntry(tid, available, decks.prototypes, decks.lastPrototype.get(tid));
        decks.lastPrototype.set(tid, protoIndex);
        const proto = data.prototypes[protoIndex];
        const taskDeckKey = tid + ':' + protoIndex;
        const indices = proto.tasks.map((_, i) => i);
        const taskIndex = nextDeckEntry(taskDeckKey, indices, decks.tasks, decks.lastTask.get(taskDeckKey));
        decks.lastTask.set(taskDeckKey, taskIndex);
        const task = proto.tasks[taskIndex];
        return {protoIndex, taskIndex, taskKey: String(task && (task.id ?? task.text ?? taskIndex))};
    }

    function copyPicks(picks) {
        return Object.fromEntries(Object.entries(picks || {}).map(([key, pick]) => [key, {...pick}]));
    }

    // Each block distributes whole rounds of tasks plus a distinct remainder.
    // Prioritise least-used prototypes and tasks, tracking usage across the batch.
    function selectedBlocks() {
        const blocks = [];
        for (const tid of getUniqueTaskIds()) for (const kind of ['main','extra']) {
            const input = document.getElementById('count-' + (kind==='extra'?'extra-':'') + tid);
            const count = Number(input?.value) || 0;
            if (!count) continue;
            const data = getPrototypeData(tid,kind), choices = [], seen = new Set();
            (data?.prototypes || []).forEach((proto,protoIndex)=>{
                if (!document.getElementById(getPrototypeCheckboxId(tid,protoIndex,kind))?.checked) return;
                (proto.tasks || []).forEach((task,taskIndex)=>{
                    const identity = JSON.stringify([task.text,task.svg_code || proto.svg_code || '',task.answer]);
                    if (seen.has(identity)) return;
                    seen.add(identity);
                    choices.push({tid,kind,protoIndex,taskIndex,taskKey:String(task.id ?? task.text ?? taskIndex)});
                });
            });
            if (!choices.length) throw Error('Отметьте хотя бы один прототип: '+(data?.title || tid)+(kind==='extra'?' (дополнительные задания)':'')+'.');
            if (!Number.isSafeInteger(count) || count < 1) throw Error('Укажите целое количество задач.');
            blocks.push({count,choices,usage:new Map(),protoUsage:new Map()});
        }
        if (!blocks.length) throw Error('Сначала выберите задания и их количество.');
        return blocks;
    }

    function planSignature(plan) {
        return JSON.stringify(plan.map(p => [p.tid,p.kind,p.protoIndex,p.taskIndex].join('/')).sort());
    }

    function diverseRound(block, length, usage, protoUsage) {
        const remaining = shuffleArray([...block.choices]);
        const picks = [];
        while (picks.length < length) {
            let best = 0;
            for (let i=1; i<remaining.length; i++) {
                const a = remaining[i], b = remaining[best];
                const taskDiff = (usage.get(a)||0) - (usage.get(b)||0);
                const protoDiff = (protoUsage.get(a.protoIndex)||0) - (protoUsage.get(b.protoIndex)||0);
                if (taskDiff < 0 || (!taskDiff && protoDiff < 0)) best = i;
            }
            const [pick] = remaining.splice(best,1);
            picks.push(pick);
            usage.set(pick,(usage.get(pick)||0)+1);
            protoUsage.set(pick.protoIndex,(protoUsage.get(pick.protoIndex)||0)+1);
        }
        return picks;
    }

    function randomBlockPlan(block) {
        const plan = [], usage = new Map(block.usage), protoUsage = new Map(block.protoUsage);
        while (plan.length < block.count) {
            plan.push(...diverseRound(block,Math.min(block.count-plan.length,block.choices.length),usage,protoUsage));
        }
        return plan;
    }

    // Exhaustive fallback for small pools, including selections larger than a pool.
    function* blockCombinations(block) {
        const pool = block.choices, size = pool.length;
        const remainder = block.count % size, base = [];
        for (let i=0; i<Math.floor(block.count/size); i++) base.push(...pool);
        const indices = Array.from({length:remainder},(_,i)=>i);
        while (true) {
            yield base.concat(indices.map(i=>pool[i]));
            let j = remainder-1;
            while (j>=0 && indices[j] === size-remainder+j) j--;
            if (j<0) return;
            indices[j]++;
            for (let i=j+1; i<remainder; i++) indices[i]=indices[i-1]+1;
        }
    }

    function* selectionCombinations(blocks,index=0,prefix=[]) {
        if (index===blocks.length) {yield prefix; return;}
        for (const part of blockCombinations(blocks[index]))
            yield* selectionCombinations(blocks,index+1,prefix.concat(part));
    }

    function makeSelectionPlans(blocks,count) {
        const plans=[], seen=new Set(), fallback=selectionCombinations(blocks);
        const ordered=document.getElementById('toggle-ordered-tasks')?.checked;
        while (plans.length<count) {
            let plan, key;
            for (let attempt=0; attempt<12; attempt++) {
                plan=blocks.flatMap(randomBlockPlan);
                key=planSignature(plan);
                if (!seen.has(key)) break;
            }
            while (seen.has(key)) {
                const next=fallback.next();
                if (next.done) return plans;
                plan=next.value; key=planSignature(plan);
            }
            seen.add(key);
            let start=0;
            const arranged=[];
            for (const block of blocks) {
                const part=plan.slice(start,start+block.count);
                for (const pick of part) {
                    block.usage.set(pick,(block.usage.get(pick)||0)+1);
                    block.protoUsage.set(pick.protoIndex,(block.protoUsage.get(pick.protoIndex)||0)+1);
                }
                if (ordered) part.sort((a,b)=>a.protoIndex-b.protoIndex || a.taskIndex-b.taskIndex);
                arranged.push(...part);
                start+=block.count;
            }
            plans.push(arranged);
        }
        return plans;
    }

    let selectionBlocks=[];
    const selectionInput=document.getElementById('ege-selection-count');
    if (selectionInput) selectionInput.addEventListener('blur',()=>{
        if (!selectionInput.value && !selectionInput.validity.badInput) selectionInput.value='1';
    });
    window.egeGenerateSelection=function(event){
        if(!selectionInput?.reportValidity()) return;
        window.safeGenerateVariant(event,selectionInput.valueAsNumber===1?'manual':'selection');
    };

    const singleVariantTitle=window.getCurrentVariantTitle;
    window.getCurrentVariantTitle=function () {
        return window.egeGenerationMode==='selection' ? 'Вариант №'+(window.egeActiveVariantIndex+1) : singleVariantTitle();
    };

    function renderSelectionEntry(entry,index) {
        window.egeActiveVariantIndex=index;
        generateVariant({manualPlan:entry.plan});
        showBatchSwitcher();
    }

    const replaceSingleTask=window.replaceManualVariantTask;
    window.replaceManualVariantTask=function(index,operation='inside') {
        if (window.egeGenerationMode!=='selection') return replaceSingleTask(index,operation);
        const plan=window.manualVariantPlan.slice(), old=plan[index];
        const block=old && selectionBlocks.find(b=>b.choices[0].tid===old.tid && b.choices[0].kind===old.kind);
        if (!old || !block) return;
        const used=new Set(plan.map(p=>planSignature([p])));
        const otherVariants=new Set(window.egeVariantBatch.filter((_,i)=>i!==window.egeActiveVariantIndex).map(e=>planSignature(e.plan)));
        const candidates=shuffleArray([...block.choices]).filter(p=>operation==='type'
            ? p.protoIndex!==old.protoIndex : p.protoIndex===old.protoIndex && p.taskIndex!==old.taskIndex);
        candidates.sort((a,b)=>Number(used.has(planSignature([a])))-Number(used.has(planSignature([b]))));
        for (const pick of candidates) {
            plan[index]=pick;
            if (!otherVariants.has(planSignature(plan))) {
                generateVariant({manualPlan:plan});
                syncActiveEntry();
                requestAnimationFrame(()=>document.querySelector('[data-manual-plan-index="'+index+'"]')?.scrollIntoView({behavior:'smooth',block:'center'}));
                return;
            }
        }
        alert('В этой выборке нет подходящей замены, которая сохранит различие вариантов.');
    };

    function captureEntry() {
        return {
            plan: window.egeGenerationMode === 'selection' ? window.manualVariantPlan.map(p=>({...p})) : undefined,
            picks: copyPicks(window.randomVariantPicks),
            number: Number(window.randomVariantNumber) || 1,
            printHTML: currentPrintHTML,
            answersHTML: currentAnswersHTML,
            tasks: (window.currentGeneratedTasks || []).map(task => ({
                taskTid: task.taskTid, text: task.text, svg: task.svg,
                answer: String(task.answer ?? ''), part: task.part
            }))
        };
    }

    function showBatchSwitcher() {
        const el = document.getElementById('ege-variant-switch');
        if (!el) return;
        const batch = window.egeVariantBatch || [];
        if (batch.length <= 1) { el.style.display = 'none'; el.innerHTML = ''; return; }
        const active = window.egeActiveVariantIndex || 0;
        el.style.display = 'block';
        el.innerHTML = '<label for="ege-active-variant">Просмотр варианта</label>' +
            '<select id="ege-active-variant" onchange="egeSelectVariant(Number(this.value))">' +
            batch.map((_, i) => `<option value="${i}" ${i === active ? 'selected' : ''}>Вариант №${i + 1}</option>`).join('') +
            '</select><div class="ege-switch-note">Файл для печати (PDF) включает все ' + batch.length +
            ' вариантов подряд. Интерактив, ссылка ученику, игра и презентация создаются для выбранного варианта.</div>';
    }

    function syncActiveEntry() {
        if (batchInProgress) return;
        const batch = window.egeVariantBatch;
        if (!Array.isArray(batch) || !batch.length || (!window.randomVariantMode && window.egeGenerationMode !== 'selection')) return;
        const i = window.egeActiveVariantIndex || 0;
        if (!batch[i]) return;
        batch[i] = captureEntry();
        showBatchSwitcher();
    }

    window.egeSelectVariant = function (index) {
        const batch = window.egeVariantBatch || [];
        if (!Number.isInteger(index) || index < 0 || !batch[index] || batchInProgress) return;
        syncActiveEntry();
        if (window.egeGenerationMode === 'selection') { renderSelectionEntry(batch[index],index); return; }
        window.egeActiveVariantIndex = index;
        window.randomVariantMode = true;
        window.randomVariantPicks = copyPicks(batch[index].picks);
        window.randomVariantNumber = index + 1;
        generateVariant({useRandomPicks:true});
        showBatchSwitcher();
    };

    function showGenerationError(err) {
        console.error(err);
        const board = document.getElementById('info-board');
        if (board) {
            board.style.display = 'block';
            board.textContent = 'Ошибка генерации: ' + (err && err.message ? err.message : String(err));
        }
    }

    window.safeGenerateVariant = function (event, requestedMode = 'manual') {
        if (event) { event.preventDefault(); event.stopPropagation(); }
        if (batchInProgress) return;
        const full = requestedMode === 'full';
        if (!full && !Array.from(document.querySelectorAll('input[id^="count-"]'))
            .some(el => Number(el.value) > 0)) {
            alert(`Сначала отметьте нужные задания. Для полного варианта 1–${examStructure.taskCount} воспользуйтесь верхней панелью.`);
            return;
        }
        const selection=requestedMode==='selection';
        let plans=null, requested=1;
        if (selection) {
            const input=document.getElementById('ege-selection-count');
            if (!input.reportValidity() || !input.value) {input.focus(); return;}
            requested=Number(input.value);
            try {
                selectionBlocks=selectedBlocks();
                plans=makeSelectionPlans(selectionBlocks,requested);
            } catch (error) {showGenerationError(error); return;}
        }
        const count = selection ? plans.length : full ? window.egeNormalizeVariantCount() : 1;
        const button = event && event.currentTarget ? event.currentTarget :
            document.querySelector(full ? '.ege-fast-btn' : '#generation-controls .btn-generate');
        const originalLabel = button ? button.textContent : '';
        if (button) {button.disabled = true; button.textContent = `Генерирую 1 из ${count}…`;}
        window.egeVariantBatch = [];
        window.egeActiveVariantIndex = 0;
        window.egeGenerationMode = selection ? 'selection' : full ? 'full' : 'manual';
        showBatchSwitcher();
        batchInProgress = true;
        const decks = createPrototypeDecks();
        let current = 0;

        function finish() {
            clearTimeout(generationTimer);
            generationTimer = null;
            cancelGeneration = null;
            batchInProgress = false;
            if (button) { button.disabled = false; button.textContent = originalLabel; }
        }
        cancelGeneration = finish;

        function makeNext() {
            generationTimer = null;
            try {
                if (selection) {
                    window.egeActiveVariantIndex=current;
                    generateVariant({manualPlan:plans[current],silent:true});
                    if (window.currentGeneratedTasks.length!==plans[current].length)
                        throw Error('Не удалось собрать все задания выборки.');
                    window.egeVariantBatch.push(captureEntry());
                    if (++current<count) {
                        if (button) button.textContent='Генерирую '+(current+1)+' из '+count+'…';
                        generationTimer=setTimeout(makeNext,0);
                    } else {
                        renderSelectionEntry(window.egeVariantBatch[0],0);
                        finish();
                        if (count<requested) {
                            const board=document.getElementById('info-board');
                            board.style.display='block';
                            board.textContent='Разных вариантов по этой выборке: '+count+' из запрошенных '+requested+'. Для большего количества отметьте ещё прототипы.';
                        }
                        document.getElementById('btn-group')?.scrollIntoView({behavior:'smooth',block:'start'});
                    }
                    return;
                }
                if (!full) {
                    generateVariant({useRandomPicks:false});
                    if (!window.currentGeneratedTasks || !window.currentGeneratedTasks.length)
                        throw Error('Не удалось собрать выбранные задания.');
                    finish();
                    document.getElementById('btn-group')?.scrollIntoView({behavior:'smooth', block:'start'});
                    return;
                }
                const picks = {};
                const missing = [];
                for (const tid of activeTaskIds) {
                    const pick = nextFullPick(tid, decks);
                    if (pick) picks[tid] = pick;
                    else missing.push(Number(tid.replace(/\D/g, '')));
                }
                if (missing.length) {
                    throw Error('Не загружена база заданий № ' + missing.join(', ') +
                        '. Обновите страницу и проверьте загрузку текущих баз заданий.');
                }
                window.randomVariantPicks = picks;
                window.randomVariantMode = true;
                window.randomVariantNumber = current + 1;
                generateVariant({useRandomPicks:true, silent:true});
                if ((window.currentGeneratedTasks || []).length !== examStructure.taskCount)
                    throw Error(`Вместо ${examStructure.taskCount} заданий сформировано ` + (window.currentGeneratedTasks || []).length);
                window.egeVariantBatch.push(captureEntry());
                current++;
                if (current < count) {
                    if (button) button.textContent = `Генерирую ${current + 1} из ${count}…`;
                    generationTimer = setTimeout(makeNext, 0);
                } else {
                    // Показываем первый вариант, как в панели ОГЭ. Соседние варианты
                    // сохраняются и печатаются в том же порядке.
                    window.egeActiveVariantIndex = 0;
                    window.randomVariantPicks = copyPicks(window.egeVariantBatch[0].picks);
                    window.randomVariantNumber = 1;
                    generateVariant({useRandomPicks:true});
                    window.egeVariantBatch[0] = captureEntry();
                    finish();
                    showBatchSwitcher();
                    document.getElementById('btn-group')?.scrollIntoView({behavior:'smooth', block:'start'});
                }
            } catch (err) {finish(); showGenerationError(err); showBatchSwitcher();}
        }
        generationTimer = setTimeout(makeNext, 0);
    };

    window.generateRandomVariant = function (event) {
        window.safeGenerateVariant(event, 'full');
    };

    const originalReplaceRandom = window.replaceRandomVariantTask;
    window.replaceRandomVariantTask = function (tid, mode = 'inside') {
        if (typeof originalReplaceRandom !== 'function') return;
        originalReplaceRandom(tid, mode);
        syncActiveEntry();
    };

    // Печать: берём сохранённый HTML каждого конкретного варианта,
    // а не генерируем задания заново при нажатии на кнопку.
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch =>
            ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    }

    function getPrintEntries() {
        if (window.egeGenerationMode === 'full' && window.egeVariantBatch.length) {
            syncActiveEntry();
            return window.egeVariantBatch;
        }
        return currentPrintHTML ? [captureEntry()] : [];
    }

    function buildPrintVariant(entry, index, withFields) {
        const source = document.createElement('div');
        source.innerHTML = entry.printHTML || '';
        const taskNodes = [...source.querySelectorAll('.task-print-block')];
        if (!taskNodes.length) throw Error('Не найдены задания для печати в варианте №' + (index + 1));

        const teacherInput = document.getElementById('teacher-name');
        const teacherName = teacherInput ? teacherInput.value.trim() : '';
        const signature = document.getElementById('toggle-signature')?.checked && teacherName
            ? `<span class="ege-exam-teacher">Подготовил(а): ${escapeHtml(teacherName)}</span>` : '';
        const heading = window.egeGenerationMode === 'full' ? `Вариант №${index + 1}` : 'Тренировочный набор';
        const brand = '<span class="ege-exam-brand">Шкатулка математических интерактивов · <a href="https://shkatulka.sistema-math.ru/" target="_blank" rel="noopener noreferrer">https://shkatulka.sistema-math.ru/</a></span>';
        const headerHtml = `<header class="ege-exam-header"><strong>ЕГЭ · профильная математика</strong><span>Тренировочная работа</span></header>`;
        const variantIntro = `<div class="ege-exam-variant-banner">${heading}</div>`;

        // Статическая векторная сетка: полностью готова ДО пагинации и печати.
        // SVG без viewBox сохраняет настоящие квадратные клетки 5x5 мм при любой высоте поля.
        function makeGrid(taskNumber, solution) {
            const id = `ege-squares-${index + 1}-${taskNumber}`;
            const cell = '18.897638'; // 5 мм при 96 CSS px / inch
            return `<div class="ege-exam-grid ${solution ? 'ege-exam-grid-solution' : 'ege-exam-grid-answer'}" aria-label="Клетчатое поле для решения">
                <svg class="ege-grid-art" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
                    <defs><pattern id="${id}" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse">
                        <path d="M ${cell} 0 H 0 V ${cell}" fill="none" stroke="#a9cee8" stroke-width="0.75"/>
                    </pattern></defs>
                    <rect x="0.5" y="0.5" width="99.9%" height="99.9%" fill="white" stroke="none" rx="1.5"/>
                    <rect x="1" y="1" width="99.65%" height="99.65%" fill="url(#${id})"/>
                </svg>
            </div>`;
        }
        const footerHtml = `${brand}${signature}<span class="ege-page-no">Лист 1</span>`;
        const articleFooter = `<footer class="ege-exam-footer">${footerHtml}</footer>`;

        const tasks = taskNodes.map((task, i) => {
            const taskInfo = entry.tasks && entry.tasks[i];
            const taskNumber = Number(String(taskInfo && taskInfo.taskTid || '').replace(/\D/g, '')) || i + 1;
            const part = Number(taskInfo && taskInfo.part);
            const second = part > 0 ? part >= 2 : taskNumber >= examStructure.secondPartFirst;
            const fields = withFields ? makeGrid(taskNumber, second) : '';
            return {
                taskNumber,
                second,
                html: `<div class="ege-exam-unit${second ? ' ege-exam-unit-second' : ''}"><section class="ege-exam-task" data-exam-task="${taskNumber}">${task.innerHTML}${fields}</section></div>`
            };
        });

        if (withFields) {
            const firstTasks = tasks.filter(task => !task.second);
            const secondTasks = tasks.filter(task => task.second);
            const firstPart = firstTasks.length ? variantIntro + firstTasks.map(task => task.html).join('') : '';
            const firstArticle = firstPart ? `<article class="ege-exam-page ege-flow-page" data-variant="${index + 1}">
                ${headerHtml}
                <div class="ege-exam-columns">
                    <div class="ege-exam-column"><div class="ege-exam-column-content">${firstPart}</div></div>
                    <div class="ege-exam-column"><div class="ege-exam-column-content"></div></div>
                </div>
                ${articleFooter}
            </article>` : '';

            const secondArticles = [];
            for (let i = 0; i < secondTasks.length; i += 2) {
                const pair = secondTasks.slice(i, i + 2);
                const panels = [0, 1].map(slot => {
                    const task = pair[slot];
                    if (!task) return '<div class="ege-solution-panel ege-solution-empty"></div>';
                    return `<div class="ege-solution-panel" data-task="${task.taskNumber}">
                        <div class="ege-solution-task-label">Задание ${task.taskNumber}</div>
                        ${task.html}
                    </div>`;
                }).join('');
                secondArticles.push(`<article class="ege-exam-page ege-solution-spread" data-variant="${index + 1}" data-task-range="${pair.map(t => t.taskNumber).join('-')}">
                    ${headerHtml}
                    <div class="ege-exam-columns ege-solution-columns">${panels}</div>
                    ${articleFooter}
                </article>`);
            }
            return firstArticle + secondArticles.join('');
        }

        const items = variantIntro + tasks.map(task => task.html).join('');
        return `<article class="ege-exam-page ege-flow-page" data-variant="${index + 1}">
            ${headerHtml}
            <div class="ege-exam-columns">
                <div class="ege-exam-column"><div class="ege-exam-column-content">${items}</div></div>
                <div class="ege-exam-column"><div class="ege-exam-column-content"></div></div>
            </div>
            ${articleFooter}
        </article>`;
    }

    function paginatePrintPages() {
        function relocate(page, original) {
            const clone = original.cloneNode(true);
            clone.querySelectorAll('.ege-exam-column-content').forEach(x => { x.innerHTML=''; });
            page.after(clone);
            return clone;
        }
        function rebalanceDrafts(page) {
            const columns = [...page.querySelectorAll('.ege-exam-column')];
            if (columns.length === 2) {
                const leftContent = columns[0].querySelector('.ege-exam-column-content');
                const rightContent = columns[1].querySelector('.ege-exam-column-content');
                if (leftContent && rightContent) {
                    const leftUnits = [...leftContent.children].filter(node => !node.classList.contains('ege-exam-variant-banner'));
                    if (!rightContent.children.length && leftUnits.length > 1) {
                        while (leftContent.scrollHeight > columns[0].clientHeight * 0.62 && leftUnits.length > 1) {
                            const move = leftContent.lastElementChild;
                            if (!move || move.classList.contains('ege-exam-variant-banner')) break;
                            rightContent.prepend(move);
                            leftUnits.pop();
                            if (rightContent.scrollHeight > columns[1].clientHeight) {
                                leftContent.appendChild(move);
                                break;
                            }
                            if (leftContent.scrollHeight <= rightContent.scrollHeight + 35) break;
                        }
                    }
                }
            }
            page.querySelectorAll('.ege-exam-column').forEach(column => {
                const content = column.querySelector('.ege-exam-column-content');
                if (!content) return;
                const grids = [...content.querySelectorAll('.ege-exam-grid-answer')];
                if (!grids.length) return;
                grids.forEach(grid => { grid.style.height = ''; });
                let free = column.clientHeight - content.scrollHeight;
                if (free > 6) {
                    const share = Math.floor(free / grids.length);
                    grids.forEach((grid, idx) => {
                        const base = grid.getBoundingClientRect().height;
                        const extra = share + (idx === grids.length - 1 ? free - share * grids.length : 0);
                        grid.style.height = Math.max(base + extra, base) + 'px';
                    });
                }
                const overflow = content.scrollHeight - column.clientHeight;
                if (overflow > 0) {
                    const last = grids[grids.length - 1];
                    const h = last.getBoundingClientRect().height;
                    last.style.height = Math.max(42, h - overflow - 2) + 'px';
                }
            });
        }

        const allRoots = [...document.querySelectorAll('.ege-flow-page')];
        allRoots.forEach(root => {
            const first = root.querySelector('.ege-exam-column-content');
            if (!first) return;
            const units = [...first.children];
            first.replaceChildren();
            const template = root.cloneNode(true);
            const pages = [root];
            let page = root, columnIndex = 0;
            const getColumns = () => [...page.querySelectorAll('.ege-exam-column')];
            const getContent = () => getColumns()[columnIndex].querySelector('.ege-exam-column-content');
            function fits() {
                const column=getColumns()[columnIndex];
                const available=page.querySelector('.ege-exam-footer').getBoundingClientRect().top-column.getBoundingClientRect().top-8;
                return getContent().scrollHeight <= available;
            }
            function advance() {
                if (columnIndex === 0) columnIndex = 1;
                else { page = relocate(page, template); pages.push(page); columnIndex = 0; }
            }
            units.forEach(unit => {
                getContent().appendChild(unit);
                if (fits()) return;
                unit.remove();
                advance();
                getContent().appendChild(unit);
                if (fits()) return;
                const inner = unit.querySelector('.ege-exam-task');
                for (const scale of [0.95, 0.9, 0.85, 0.8, 0.75]) {
                    if (fits()) break;
                    inner.style.setProperty('--ege-task-font', (10.6 * scale) + 'pt');
                    inner.style.setProperty('--ege-img-height', (36 * scale) + 'mm');
                }
                if (!fits()) console.warn('Печатное задание выше колонки: ', unit.dataset.examTask);
            });
            pages.forEach(p => {
                p.classList.remove('ege-flow-page');
                rebalanceDrafts(p);
            });
        });


        const variantIds = [...new Set([...document.querySelectorAll('.ege-exam-page[data-variant]')].map(page => page.dataset.variant))];
        variantIds.forEach(variantId => {
            const pages = [...document.querySelectorAll(`.ege-exam-page[data-variant="${variantId}"]`)];
            pages.forEach((page, i) => {
                const label = page.querySelector('.ege-page-no');
                if (label) label.textContent = 'Лист ' + (i + 1);
            });
        });
        document.body.classList.add('ege-print-ready');
    }

    function formatKeyAnswer(answer) {
        return escapeHtml(answer)
            .replace(/&lt;(\/?b)&gt;/gi, '<$1>')
            .replace(/&lt;br\s*\/?&gt;/gi, '<br>');
    }


    // Table answers may contain a single very wide MathJax formula. Break only
    // independent equations in a displayed list, preserving every separator.
    function formatTableKeyAnswer(answer) {
        return formatKeyAnswer(answer).replace(/\\\(([\s\S]*?)\\\)|\$([^$\n]+)\$/g, (original, parens, dollars) => {
            const tex = parens ?? dollars;
            if (!/^x\s*=/.test(tex.trim())) return original;
            const parts = tex.split(/;\s*\\;\s*(?=x\s*=)/);
            if (parts.length < 2) return original;
            const open = parens !== undefined ? '\\(' : '$';
            const close = parens !== undefined ? '\\)' : '$';
            return parts.map((part, i) => open + part + (i < parts.length - 1 ? ';' : '') + close).join(' ');
        });
    }

    // Runs in the downloaded print document, after MathJax. No clipping:
    // shrink only individually oversized formulas and repeat table headers
    // on a continuation sheet if unusually tall answers need more space.
    function fitPrintKeyTables() {
        const tables = [...document.querySelectorAll('table.ege-answer-table')];
        for (const table of tables) {
            for (const cell of table.querySelectorAll('td')) {
                const style = getComputedStyle(cell);
                const available = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2;
                if (available <= 0) continue;
                for (const math of cell.querySelectorAll('mjx-container, img.ege-pdf-math')) {
                    for (let attempt = 0; attempt < 4; attempt++) {
                        const rect = math.getBoundingClientRect();
                        if (!rect.width || rect.width <= available) break;
                        const scale = available / rect.width * .985;
                        if (math.matches('img')) {
                            math.style.setProperty('width', rect.width * scale + 'px', 'important');
                            math.style.setProperty('height', rect.height * scale + 'px', 'important');
                        } else {
                            math.style.setProperty('font-size', parseFloat(getComputedStyle(math).fontSize) * scale + 'px', 'important');
                        }
                    }
                }
            }
        }
        for (const original of tables) {
            let table = original;
            let sheet = table.closest('.ege-keys-page, .ege-key-sheet');
            if (!sheet) continue;
            const areaFor = page => page.querySelector('.ege-keys-content') || page;
            const overflows = page => {
                const area = areaFor(page);
                const last = area.querySelector('.ege-keys-note') || area.querySelector('table');
                if (!last) return false;
                const bottom = area.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(area).paddingBottom) || 0);
                return last.getBoundingClientRect().bottom > bottom - 1;
            };
            while (overflows(sheet) && table.tBodies[0].rows.length > 1) {
                const next = sheet.cloneNode(true);
                const nextTable = next.querySelector('table.ege-answer-table');
                const nextBody = nextTable.tBodies[0];
                nextBody.replaceChildren();
                sheet.after(next);
                const body = table.tBodies[0];
                while (overflows(sheet) && body.rows.length > 1) nextBody.prepend(body.rows[body.rows.length - 1]);
                if (!nextBody.rows.length) {next.remove(); break;}
                sheet = next;
                table = nextTable;
            }
        }
    }

    function buildPrintKeys(entries) {
        if (window.egeGenerationMode !== 'full' || !entries.length ||
            !entries.every(e => e.tasks && e.tasks.length === examStructure.taskCount)) return '';
        const sheets = [];
        for (let start = 0; start < entries.length; start += 4) {
            const group = entries.slice(start, start + 4);
            const columnHeads = group.map((_, i) => `<th>Вариант №${start + i + 1}</th>`).join('');
            const rows = activeTaskIds.map((tid, i) => {
                const cells = group.map(e => {
                    const task = e.tasks.find(t => String(t.taskTid || '') === tid);
                    return `<td>${formatTableKeyAnswer(task ? task.answer : '—')}</td>`;
                }).join('');
                return `<tr><th scope="row">${i + 1}</th>${cells}</tr>`;
            }).join('');
            sheets.push(`<article class="ege-exam-page ege-keys-page" aria-label="Ключи ответов">
                <header class="ege-exam-header"><strong>ЕГЭ · профильная математика</strong><strong>Ключи ответов</strong></header>
                <section class="ege-keys-content"><h1>Ответы к полным вариантам ЕГЭ</h1>
                <p>Варианты №${start + 1}–${start + group.length} · задания 1–${examStructure.taskCount}</p>
                <table class="ege-answer-table"><thead><tr><th>№ задания</th>${columnHeads}</tr></thead>
                <tbody>${rows}</tbody></table>
                <div class="ege-keys-note">В заданиях ${examStructure.secondPartFirst}–${examStructure.taskCount} приведены итоговые ответы, если они указаны в базе. Развёрнутое решение проверяет учитель.</div></section>
                <footer class="ege-exam-footer"><span class="ege-exam-brand">Шкатулка математических интерактивов · <a href="https://shkatulka.sistema-math.ru/" target="_blank" rel="noopener noreferrer">https://shkatulka.sistema-math.ru/</a></span><span>Ключи ответов</span></footer>
            </article>`);
        }
        return sheets.join('');
    }

    function buildPrintDocument(entries, withFields) {
        const pages = entries.map((entry, i) => buildPrintVariant(entry, i, withFields)).join('\n') + buildPrintKeys(entries);
        const generatorAssetsBase = new URL('./', window.location.href).href
            .replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        const printCSS = `
            @page{size:A4 landscape;margin:9mm 10mm 15mm;}
            *{box-sizing:border-box;}
            html,body{margin:0;padding:0;background:white;color:#111;font-family:"Times New Roman",Times,serif;}
            .ege-exam-page{width:277mm;height:181mm;max-height:181mm;margin:0;padding:0 0 11mm;overflow:hidden;position:relative;display:flex;flex-direction:column;break-after:page;page-break-after:always;}
            .ege-exam-page:last-child{break-after:auto;page-break-after:auto;}
            .ege-exam-header{height:9mm;flex:0 0 9mm;display:flex;justify-content:space-between;align-items:center;border-bottom:.45pt solid #8e9ba6;margin:0 0 3mm;font-size:10.1pt;letter-spacing:.08pt;color:#263640;}
            .ege-exam-header span{font-size:8.3pt;letter-spacing:.7pt;text-transform:uppercase;color:#707e8a;}
            .ege-exam-variant-banner{display:block;break-after:avoid;page-break-after:avoid;text-align:left;font-size:15.4pt;font-weight:700;letter-spacing:.1pt;color:#152d3d;line-height:1.25;margin:0 0 5mm;padding:0 0 2.1mm;border-bottom:.5pt solid #d4dce2;}
            .ege-exam-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:9mm;flex:1 1 auto;min-height:0;align-items:stretch;}
            .ege-exam-column{height:100%;min-height:0;min-width:0;overflow:hidden;}
            .ege-exam-column-content{display:flow-root;min-width:0;}
            .ege-exam-footer{position:absolute;left:0;right:0;bottom:2mm;height:7mm;min-height:7mm;border-top:.4pt solid #d8dee4;display:flex;align-items:center;justify-content:space-between;font-size:8.7pt;color:#334657;gap:3mm;background:white;}
            .ege-exam-brand{white-space:nowrap;}
            .ege-exam-footer a{color:#1f4b66;text-decoration:underline;text-decoration-color:#9aafbd;text-underline-offset:1pt;pointer-events:auto;}
            .ege-exam-teacher{flex:1 1 auto;text-align:center;overflow-wrap:anywhere;}
            .ege-exam-unit{break-inside:avoid;page-break-inside:avoid;display:flow-root;margin-bottom:2.7mm;}
            .ege-exam-task{font:var(--ege-task-font,10.6pt)/1.24 "Times New Roman",Times,serif;max-width:100%;overflow-wrap:break-word;}
            .ege-exam-task .task-print-flex{display:flex;align-items:flex-start;gap:2mm;min-width:0;}
            .ege-exam-task .task-print-num{font-size:11pt;font-weight:700;flex:0 0 7mm;width:7mm;white-space:nowrap;}
            .ege-exam-task .task-print-num::after{content:".";}
            .ege-exam-task .task-print-text{min-width:0;flex:1 1 auto;font-size:inherit;line-height:inherit;overflow-wrap:break-word;}
            .ege-exam-task .task-print-text p{margin:0 0 .85mm;line-height:inherit;}
            .ege-exam-task .task-print-text div{max-width:100%;}
            .ege-exam-task .task-print-answer{font-size:8.6pt;margin:.8mm 0 0!important;color:#444!important;}
            .ege-exam-task .task-print-img{flex:0 0 28%;width:28%;max-width:40mm;min-width:0;display:block;overflow:visible;}
            .ege-exam-task .task-print-img img,.ege-exam-task .task-print-img svg{display:block;width:100%;height:auto;max-width:100%;max-height:var(--ege-img-height,32mm);object-fit:contain;overflow:visible;}
            .ege-exam-task .task-print-text img,.ege-exam-task .task-print-text svg:not(mjx-container svg){display:block;max-width:100%!important;max-height:var(--ege-img-height,32mm)!important;width:auto!important;height:auto!important;object-fit:contain;margin:.8mm auto;overflow:visible;}
            .ege-exam-task img,.ege-exam-task svg:not(mjx-container svg){max-width:100%;}
            mjx-assistive-mml{display:none!important;}
            .ege-exam-task mjx-container[display="true"]{margin:0.8em 0!important;}
            .ege-exam-task mjx-container svg{display:inline-block!important;max-width:none!important;max-height:none!important;margin:0!important;}
            .ege-exam-task .sticker-print{position:static!important;transform:none!important;flex:0 0 18mm!important;width:18mm!important;max-width:18mm!important;min-width:0!important;margin:0!important;}
            .ege-exam-task .sticker-print img{width:100%;max-height:17mm;object-fit:contain;}
            .ege-exam-task .sticker-print div{font-size:6.5pt!important;line-height:1.04!important;}
            .ege-exam-task table{font-size:8.5pt;border-collapse:collapse;max-width:100%;}
            .ege-exam-task td,.ege-exam-task th{padding:.6mm;border:1px solid #777;}
            .ege-exam-task mjx-container{max-width:100%;font-size:97%!important;}
            /* Надёжная векторная клетка 5 × 5 мм — SVG находится в исходной HTML-разметке. */
            .ege-exam-grid{position:relative;display:block;box-sizing:border-box;min-width:0;overflow:hidden;border:1px solid #9bc2df;border-radius:2px;margin:2.2mm 0 0 7mm;background:white;}
            .ege-exam-grid > svg.ege-grid-art{position:absolute;inset:0;display:block!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;overflow:hidden!important;}
            
            .ege-exam-grid-answer{height:17.8mm;}
            .ege-solution-spread{padding-bottom:11mm;}
            .ege-solution-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:9mm;flex:1 1 auto;min-height:0;align-items:stretch;}
            .ege-solution-panel{display:flex;flex-direction:column;min-height:0;min-width:0;height:100%;}
            .ege-solution-panel .ege-exam-unit{margin-bottom:0;display:flex;flex-direction:column;min-height:0;flex:1 1 auto;}
            .ege-solution-panel .ege-exam-task{display:flex;flex-direction:column;min-height:0;flex:1 1 auto;}
            .ege-solution-panel .task-print-flex{flex:0 0 auto;}
            .ege-solution-panel .task-print-num{display:none;}
            .ege-solution-panel .ege-exam-task .task-print-text{font-size:10pt;line-height:1.22;}
            .ege-solution-empty{border:0;min-height:0;}
            .ege-solution-task-label{text-align:left;font-size:12pt;font-weight:700;color:#253946;margin:0 0 2.2mm;padding-bottom:1.4mm;border-bottom:.35pt solid #e1e5e9;}
            .ege-exam-grid-solution{margin:2.6mm 0 0;flex:1 1 auto;min-height:48mm;}
            .ege-keys-content{flex:1 1 auto;min-height:0;padding:3mm 10mm 0;overflow:hidden;}
            .ege-keys-content h1{text-align:center;font-size:14pt;margin:0 0 2mm;}
            .ege-keys-content p{text-align:center;font-size:10pt;margin:0 0 3mm;}
            .ege-keys-content table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.5pt;line-height:1.12;}
            .ege-keys-content th,.ege-keys-content td{border:.5pt solid #888;padding:.7mm 1.3mm;vertical-align:middle;text-align:center;overflow-wrap:anywhere;}
            .ege-keys-content thead th{font-weight:700;background:#f5f5f5;}
            .ege-answer-table thead th:first-child{width:9%;}
            .ege-answer-table td mjx-container,.ege-answer-table td img.ege-pdf-math{display:inline-block;max-width:none;}
            .ege-keys-content tbody th{font-weight:700;background:#fafafa;}
            .ege-keys-content tr{break-inside:avoid;page-break-inside:avoid;}
            .ege-keys-note{font-size:8pt;margin-top:3mm;color:#555;}
            .ege-print-ready .ege-exam-page{visibility:visible;}
            @media screen{body{background:#eef2f5;padding:15px;}.ege-exam-page{background:#fff;margin:0 auto 14px;box-shadow:0 5px 24px #0002;}}
            @media print{body{background:#fff;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact;}.ege-exam-page{box-shadow:none!important;margin:0!important;}}
        `;
        return `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><title>ЕГЭ · варианты для печати</title>
            <base href="${generatorAssetsBase}">
            <script>window.MathJax={tex:{inlineMath:[['$','$'],['\\\\(','\\\\)']],processEscapes:true,macros:{tg:'\\\\operatorname{tg}',ctg:'\\\\operatorname{ctg}',arctg:'\\\\operatorname{arctg}',arcctg:'\\\\operatorname{arcctg}'}},chtml:{adaptiveCSS:false}};<\/script>
            <script src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js"><\/script>
            <style>${printCSS}</style></head><body class="${withFields ? 'ege-with-fields' : 'ege-compact'}">
            ${pages}<script>(async function(){try{if(window.MathJax&&MathJax.startup)await MathJax.startup.promise;
                await Promise.all([...document.images].map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;setTimeout(resolve,3500);})));}
                catch(e){console.error(e);} (${paginatePrintPages.toString()})();
                await (document.fonts ? document.fonts.ready : Promise.resolve());
                window.egeFitPrintKeyTables = ${fitPrintKeyTables.toString()}; window.egeFitPrintKeyTables();
                setTimeout(function(){window.print();},400);
            })();<\/script></body></html>`;
    }

    function selectionDocument(withFields,keys,entries=null) {
        if(!entries) {syncActiveEntry(); entries=window.egeVariantBatch;}
        const teacher=document.getElementById('toggle-signature')?.checked
            ? document.getElementById('teacher-name')?.value.trim() : '';
        const signature=teacher ? '<small>'+escapeHtml(teacher)+'</small>' : '';
        const pages=entries.map((entry,i)=>{
            const header='<header class="print-header"><h1>'+ (keys?'Ответы · ':'')+'Вариант №'+(i+1)+'</h1>'+signature+'</header>';
            const source=document.createElement('div');
            if (keys) {
                entry.tasks.forEach((task,n)=>{
                    const line=document.createElement('div');
                    line.className='task-print-block key';
                    line.innerHTML='<b>'+(n+1)+'.</b> '+formatKeyAnswer(task.answer);
                    source.append(line);
                });
            } else {
                source.innerHTML=entry.printHTML;
                for (const task of source.querySelectorAll('.task-print-block')) {
                    if (withFields) {
                        const field=document.createElement('div');
                        field.className='selection-grid';
                        const index=[...source.querySelectorAll('.task-print-block')].indexOf(task);
                        if(Number(entry.tasks[index]?.part)>=2) field.style.height='45mm';
                        task.append(field);
                    }
                }
            }
            return '<main class="print-page selection-print">'+header+source.innerHTML+'</main>';
        });
        const base=escapeHtml(new URL('./',location.href).href);
        return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><base href="${base}">
            <script>window.MathJax={tex:{inlineMath:[['$','$'],['\\\\(','\\\\)']],processEscapes:true,macros:{tg:'\\\\operatorname{tg}',ctg:'\\\\operatorname{ctg}',arctg:'\\\\operatorname{arctg}',arcctg:'\\\\operatorname{arcctg}'}}};<\/script>
            <script src="mathjax-tex-mml-svg.js"><\/script>
            <style>@page{size:A4 portrait}*{box-sizing:border-box}body{margin:0;color:#171717;font:12pt/1.3 "Times New Roman",serif}
            .print-header h1{font-size:17pt;margin:0 0 3mm;border-bottom:1px solid #879cb0;padding-bottom:2mm}
            h3{font-size:12pt;margin:3mm 0 2mm!important;padding:1.5mm 2mm!important}
            .task-print-block{margin:0 0 3mm}.task-print-flex{display:flex;align-items:flex-start;gap:2mm}
            .task-print-num{font-weight:bold;flex:none}.task-print-num::after{content:"."}
            .task-print-text{flex:1;min-width:0}.task-copy p{margin:0 0 1.5mm}.task-print-answer{font-size:10pt}
            .task-print-img{width:26%;flex:none}.task-copy img,.task-print-img :is(img,svg){display:block;max-width:100%;max-height:58mm;width:auto;height:auto;margin:1mm auto}
            .sticker-print img{max-height:16mm}.task-copy table{border-collapse:collapse;max-width:100%;width:100%;font-size:10pt}
            .task-copy td,.task-copy th{border:1px solid #abb8c0;padding:1mm;overflow-wrap:anywhere}
            .selection-grid{height:25mm;border:1px solid #aebcc6;margin:2mm 0;background-image:linear-gradient(to right,#c0cbd2 1px,transparent 1px),linear-gradient(to bottom,#c0cbd2 1px,transparent 1px);background-size:5mm 5mm}
            .key{margin:0 0 1mm}</style></head><body>${pages.join('')}</body></html>`;
    }

    function printDownload(html, filename) {
        return window.egeDownloadReadyPrintPdf(html, filename.replace(/\.html$/i,'.pdf'));
    }

    const originalSelectiveDownloadPrintPDF = window.downloadPrintPDF;

    function choosePrintMode() {
        document.getElementById('ege-print-dialog')?.remove();
        const overlay = document.createElement('div');
        overlay.id = 'ege-print-dialog';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2147482000;background:#07111bc0;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
        const selective = window.egeGenerationMode !== 'full' || !window.egeVariantBatch.length;
        overlay.innerHTML = `<div role="dialog" aria-modal="true" aria-labelledby="ege-print-title" style="background:white;color:#192b3c;width:min(510px,96vw);padding:25px;border:2px solid #ffb347;border-radius:14px;box-shadow:0 15px 55px #0006;font:15px/1.4 Arial,sans-serif;">
            <h2 id="ege-print-title" style="font-size:22px;margin:0 0 9px;color:#263849;">Как подготовить варианты к печати?</h2>
            <p style="margin:0 0 18px;color:#526474">${selective
                ? 'Выборочная сборка: прежний вертикальный A4 и исходное расположение заданий. С полями и без полей — одинаковый макет.'
                : 'Быстрые полные варианты: горизонтальный формат A4, две колонки, печать всей пачки.'}</p>
            <button data-ege-print="compact" style="display:block;width:100%;text-align:left;cursor:pointer;border:1px solid #ffcc80;border-radius:9px;background:#fff7e9;padding:13px 15px;margin-bottom:10px;font:inherit"><b>${selective ? 'Исходный вариант — без полей' : 'Компактный PDF — без полей для решения'}</b><small style="display:block;color:#666;margin-top:5px">${selective ? 'Прежняя выборочная печать без изменения ориентации и оформления.' : 'Компактная печать полных вариантов ЕГЭ.'}</small></button>
            <button data-ege-print="fields" style="display:block;width:100%;text-align:left;cursor:pointer;border:1px solid #b6cde0;border-radius:9px;background:#f4f9fe;padding:13px 15px;font:inherit"><b>С полями для решения</b><small style="display:block;color:#666;margin-top:5px">${selective ? 'Тот же вертикальный макет выборочной сборки: под выбранными заданиями добавляются квадратные клетчатые поля.' : `Для 1–${examStructure.firstPartLast} поля распределяются автоматически, а для ${examStructure.secondPartFirst}–${examStructure.taskCount} — по два задания на горизонтальной странице с большими клетчатыми полями.`}</small></button>
            <div style="text-align:right;margin-top:14px"><button data-ege-cancel style="border:0;background:transparent;color:#526474;cursor:pointer;padding:7px;">Отмена</button></div></div>`;
        const close = () => {document.removeEventListener('keydown', onKey); overlay.remove();};
        const onKey = ev => {if (ev.key === 'Escape') close();};
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('click', ev => {if (ev.target === overlay || ev.target.closest('[data-ege-cancel]')) close();});
        overlay.querySelectorAll('[data-ege-print]').forEach(button => {
            button.addEventListener('click', () => {
                const mode = button.dataset.egePrint;
                close();
                requestAnimationFrame(() => window.downloadPrintPDF(mode));
            });
        });
        document.body.appendChild(overlay);
        requestAnimationFrame(()=>{
            if(!overlay.isConnected || !window.egePreparePrintPdf) return;
            try {
                if(window.egeGenerationMode==='selection') window.egePreparePrintPdf(selectionDocument(false,false));
                else if(!selective) window.egePreparePrintPdf(buildPrintDocument(getPrintEntries(),false));
            } catch(error) {console.warn('Предварительная подготовка PDF',error);}
        });
        overlay.querySelector('[data-ege-print="compact"]').focus();
    }

    window.downloadPrintPDF = function (mode) {
        if (!currentPrintHTML && !window.egeVariantBatch.length) {
            alert('Сначала сгенерируйте вариант!'); return;
        }
        if (mode !== 'compact' && mode !== 'fields') {choosePrintMode(); return;}
        if (window.egeGenerationMode==='selection') return printDownload(selectionDocument(mode==='fields',false),'ЕГЭ_варианты_по_выборке.pdf');
        // Ручная/выборочная сборка: неизменный исходный портретный шаблон.
        // Вторая кнопка лишь добавляет поля, но не переключает на макет пачки.
        if (window.egeGenerationMode !== 'full' || !window.egeVariantBatch.length) {
            return originalSelectiveDownloadPrintPDF(mode === 'fields');
        }
        try {
            const entries = getPrintEntries();
            const html = buildPrintDocument(entries, mode === 'fields');
            return window.egeDownloadReadyPrintPdf(html, 'ЕГЭ_Варианты_' + (mode === 'compact' ? 'Компактно' : 'С_полями') + '.pdf');
        } catch(err) {showGenerationError(err);}
    };

    // Для полной пачки единые ключи ко всем вариантам. Ручной набор продолжает
    // пользоваться исходной функцией скачивания ответов.
    const originalDownloadAnswers = window.downloadAnswers;
    window.downloadAnswers = function () {
        if (window.egeGenerationMode==='selection') return printDownload(selectionDocument(false,true),'ЕГЭ_ответы_по_выборке.pdf');
        if (window.egeGenerationMode !== 'full' || !window.egeVariantBatch.length) {
            if(!currentAnswersHTML) return;
            return printDownload(selectionDocument(false,true,[captureEntry()]),'ЕГЭ_ответы.pdf');
        }
        syncActiveEntry();
        const batch = window.egeVariantBatch;
        const htmlRows = [];
        for (let start = 0; start < batch.length; start += 4) {
            const slice = batch.slice(start, start + 4);
            const columns = slice.map((_, i) => `<th>Вариант №${start + i + 1}</th>`).join('');
            const rows = activeTaskIds.map((tid, taskIndex) => `<tr><th>${taskIndex + 1}</th>${slice.map(v => {
                const task = v.tasks.find(t => String(t.taskTid || '') === tid);
                return `<td>${formatTableKeyAnswer(task ? task.answer : '—')}</td>`;
            }).join('')}</tr>`).join('');
            htmlRows.push(`<section class="ege-key-sheet"><h2>Ответы к вариантам №${start + 1}–${start + slice.length}</h2><table class="ege-answer-table"><thead><tr><th>№</th>${columns}</tr></thead><tbody>${rows}</tbody></table></section>`);
        }
        const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><title>ЕГЭ · ключи</title>
            <style>@page{size:A4 landscape;margin:12mm}body{font:12pt/1.25 'Times New Roman',serif;color:#111;margin:15px}section{break-after:page;page-break-after:always}section.ege-key-sheet{display:flow-root;box-sizing:border-box;width:265mm;height:186mm;margin:0 auto}section.ege-key-sheet h2{margin:0 0 3mm}@media print{html,body{margin:0;padding:0}section.ege-key-sheet{height:180mm}}section:last-child{break-after:auto}h2{text-align:center;font-size:16pt}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border:.6pt solid #888;padding:.8mm 1.3mm;overflow-wrap:anywhere;text-align:center}thead th{background:#eee}td{font-size:10pt}.ege-answer-table thead th:first-child{width:9%}.ege-answer-table td mjx-container,.ege-answer-table td img.ege-pdf-math{display:inline-block;max-width:none}</style></head><body>${htmlRows.join('')}<script>window.MathJax={tex:{inlineMath:[['$','$'],['\\\\(','\\\\)']]}};<\/script><script src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js"><\/script><script>window.egeFitPrintKeyTables = ${fitPrintKeyTables.toString()}; window.__egeKeyLayoutReady=(async function(){if(window.MathJax&&MathJax.startup)await MathJax.startup.promise;await (document.fonts?document.fonts.ready:Promise.resolve());window.egeFitPrintKeyTables();})();<\/script></body></html>`;
        printDownload(html, 'ЕГЭ_Ключи_к_' + batch.length + '_вариантам.html');
    };
})();
