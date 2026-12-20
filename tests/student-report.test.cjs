const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'..','ege_result_card.js'),'utf8');
let download='',drawn=[],forbidden=0;
function elem(tag){return {tag,children:[],style:{},textContent:'',appendChild(x){this.children.push(x);return x},querySelector(){return null},setAttribute(){},addEventListener(k,fn){this.handler=fn},click(){download=this.download},remove(){},getContext(){return {fillRect(){},fillText(t){drawn.push(t)}}},toDataURL(){return 'data:image/png;base64,test'}}}
const host=elem('div'),body=elem('body');
const navigator={clipboard:{writeText:async()=>forbidden++},share:async()=>forbidden++};
const sandbox={document:{getElementById:()=>host,createElement:elem,body},navigator,Date};
vm.runInNewContext(code,sandbox);
const data={email:'teacher@example.org',title:'Тренировка',finished:Date.now(),seconds:125,correct:1,wrong:1,empty:1,manualTasks:['2','4'],rows:[{taskNum:'1',status:'correct',studentAnswer:'4'},{taskNum:'3',topic:'Графики функций',status:'wrong',studentAnswer:'private@example.org'},{taskNum:'5',status:'empty'}]};
function check(d){
  host.children=[];drawn=[];download='';
  sandbox.egeStudentReport(d);
  assert.match(host.children[0].textContent,/Время выполнения:/);
  const buttons=host.children[1].children.filter(x=>x.tag==='button');
  assert.equal(buttons.length,1);assert.equal(buttons[0].textContent,'Скачать карточку итогов');
  buttons[0].handler();assert.equal(download,'Карточка_итогов.png');
  assert.equal(forbidden,0); assert(!drawn.join(' ').includes('@example.org'));
}
check(data);
assert(drawn.includes('№ 1  +'));assert(drawn.includes('№ 2  Р'));assert(drawn.includes('№ 3  −'));assert(drawn.includes('№ 5  ·'));
assert(drawn.some(x=>x.includes('Графики функций')));assert(drawn.some(x=>x.includes('2 мин 5 с')));
check({...data,rows:[],correct:0,wrong:0,empty:0});assert(drawn.includes('Вторая часть'));assert(drawn.includes('№ 4  Р'));
check({...data,manualTasks:[],rows:Array.from({length:250},(_,i)=>({taskNum:String(i+1),status:'correct'}))});assert(drawn.includes('№ 250  +'));
assert(!/navigator\.(?:share|clipboard)|mailto:/.test(code));
console.log('PASS: only PNG, actual task numbers, elapsed time, manual second part, no share or email');
